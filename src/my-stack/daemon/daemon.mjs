// FILE GENERATED - DO NOT EDIT: copied from my-stack (daemon) by `my-stack update`; edit it in the my-stack repo.
import { closeSync, mkdirSync, openSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { autostartEnabled, autostartEntry, disableAutostart, enableAutostart } from './autostart.mjs'
import { buildIdOf } from './buildId.mjs'
import { isAlive, spawnHidden } from './proc.mjs'
import { announce, withdraw } from './registry.mjs'

/** @typedef {import('./autostart.mjs').RunCommand} RunCommand */

/**
 * @typedef {object} DaemonConfig
 * @property {string} name lowercase `[a-z0-9-]`: log lines, registry and autostart file names
 * @property {string} version the running code's version (package.json)
 * @property {number | (() => number)} port on 127.0.0.1; a function when it comes from an env var or a config file
 * @property {string} logDir `daemon.log` goes there (a detached start appends the daemon's stdout and stderr to it)
 * @property {RunCommand} run the daemon process in the foreground (your CLI's `daemon run`): what `start` spawns detached
 * @property {RunCommand} [start] starts it detached and returns (your CLI's `daemon start`): what Windows runs at
 *   login; without one, `run` with its output appended to the log
 * @property {string} [home] what this daemon serves (a folder): a daemon serving another one is stale
 * @property {string[]} [buildFiles] files or folders whose change means a new build (`dist`); default: the version
 * @property {string} [codeDir] where the daemon's code runs from (a checkout, an install): a daemon running another
 *   one's code is left alone by `restartIfStale`; default: the folder of `run`'s first argument when absolute
 * @property {string} [autostartLabel] macOS LaunchAgent label; default `my-stack.<name>`
 * @property {(line: string) => void} [log] default: stdout, `<ISO date> [<name> daemon] <line>`
 * @property {boolean} [logTimestamp] false: the default log leaves the date out (the process's console already
 *   dates its lines); default true
 * @property {number} [timeoutMs] how long start and stop wait; default 5000
 * @property {number} [healthTimeoutMs] how long a health check waits for an answer; default 3000. A daemon that
 *   accepts the connection but answers later is busy, not down
 * @property {string[]} [allowedHosts] `Host` headers accepted besides `127.0.0.1:<port>` and `localhost:<port>`
 */

/**
 * The `/api/health` body. Fields can be missing on a daemon older than the kit: it is then stale.
 * @typedef {object} DaemonHealth
 * @property {string} name
 * @property {string} version
 * @property {string} buildId
 * @property {string | null} home
 * @property {number} pid
 * @property {number} port
 * @property {string | null} startedAt ISO date
 * @property {string | null} [codeDir] where its code runs from
 */

/**
 * What answers on the daemon's port: `up` (its health), `busy` (it took the connection but did not answer in time:
 * blocked, alive), `down` (connection refused or reset), `other` (an answer that is not a daemon's health).
 * @typedef {{ state: 'up', health: DaemonHealth } | { state: 'busy' | 'down' | 'other' }} Probe
 */

/**
 * @typedef {object} ReadyOptions
 * @property {() => void | Promise<void>} [onStop] the daemon's own cleanup (close its server, stop its jobs) on
 *   `/api/shutdown`, SIGINT, SIGTERM; the process exits after it
 */

/**
 * @typedef {object} ListenOptions
 * @property {import('node:http').RequestListener} [handler] every request but the daemon routes; default: 404
 * @property {() => void | Promise<void>} [onStop]
 */

const sleep = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * One local daemon: the CLI side (health, start, stop, restartIfStale, autostart) and the daemon side (ready,
 * routes, listen), from one config shared by both.
 * @param {DaemonConfig} config
 */
export function defineDaemon(config) {
  const { name, version } = config
  if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) throw new Error(`daemon name "${name}": lowercase letters, digits and dashes only`)
  const stamp = config.logTimestamp === false ? () => '' : () => `${new Date().toISOString()} `
  const log = config.log ?? ((/** @type {string} */ line) => console.log(`${stamp()}[${name} daemon] ${line}`))
  const timeoutMs = config.timeoutMs ?? 5000
  const healthTimeoutMs = config.healthTimeoutMs ?? 3000
  const firstArg = config.run.args[0]
  const codeDir = config.codeDir ?? (firstArg && isAbsolute(firstArg) ? dirname(firstArg) : null)
  const port = () => (typeof config.port === 'function' ? config.port() : config.port)
  const url = () => `http://127.0.0.1:${port()}`
  const logFile = join(config.logDir, 'daemon.log')
  const home = config.home ?? null
  const buildId = () => (config.buildFiles?.length ? buildIdOf(config.buildFiles) : version)
  /** @type {import('./autostart.mjs').AutostartSpec} */
  const autostartSpec = { name, run: config.run, start: config.start, logFile, label: config.autostartLabel }

  // ---- CLI side --------------------------------------------------------------------------------------------------

  /**
   * What answers on the port. A timeout is `busy`, never `down`: a daemon blocked for a few seconds (a long scan)
   * must not be started twice, nor reported stopped.
   * @returns {Promise<Probe>}
   */
  async function probe() {
    try {
      const res = await fetch(`${url()}/api/health`, { signal: AbortSignal.timeout(healthTimeoutMs) })
      const body = res.ok ? await res.json().catch(() => null) : null
      return body && typeof body === 'object' && !Array.isArray(body) ? { state: 'up', health: /** @type {DaemonHealth} */ (body) } : { state: 'other' }
    } catch (error) {
      // Anything but a timeout (refused, reset) means no daemon there.
      const { name: kind } = /** @type {Error} */ (error)
      return { state: kind === 'TimeoutError' || kind === 'AbortError' ? 'busy' : 'down' }
    }
  }

  /** The health of the daemon on the port (ours or another kit daemon), or null: down, busy or not a daemon (`probe` tells them apart). */
  async function health() {
    const p = await probe()
    return p.state === 'up' ? p.health : null
  }

  // Deadlines in wall time: one probe of a busy daemon takes healthTimeoutMs, not the 100 ms step.
  /** The health once the daemon answers, waiting while it is busy; null when down; throws when busy too long or not a daemon. */
  async function answering() {
    let p = await probe()
    for (const end = Date.now() + timeoutMs; p.state === 'busy' && Date.now() < end; ) {
      await sleep(100)
      p = await probe()
    }
    if (p.state === 'up') return p.health
    if (p.state === 'down') return null
    throw new Error(p.state === 'busy'
      ? `the ${name} daemon on port ${port()} is busy (no health answer for ${timeoutMs / 1000} s): see ${logFile}`
      : `port ${port()} is taken by a program that is not a daemon`)
  }

  const samePath = (/** @type {string} */ a, /** @type {string} */ b) =>
    process.platform === 'win32' ? resolve(a).toLowerCase() === resolve(b).toLowerCase() : resolve(a) === resolve(b)

  /**
   * Where the running daemon's code runs from when it is another checkout's or install's than this code's, else
   * null (this one, or unknown: a daemon older than the field counts as this one).
   * @param {DaemonHealth} running
   */
  const otherCode = (running) => (running.codeDir && codeDir && !samePath(running.codeDir, codeDir) ? running.codeDir : null)

  // A daemon older than the kit answers no name: it counts as ours (and stale, its build id missing).
  const ours = (/** @type {DaemonHealth} */ h) => h.name === undefined || h.name === name
  const assertOurs = (/** @type {DaemonHealth} */ h) => {
    if (!ours(h)) throw new Error(`port ${port()} is taken by the ${h.name} daemon (PID ${h.pid}), not ${name}`)
  }

  /**
   * Why `running` is not this code's daemon (`version 1.2.0 -> 1.3.0`), or null when it is current.
   * @param {DaemonHealth} running
   */
  function staleReason(running) {
    const reasons = []
    if (running.version !== version) reasons.push(`version ${running.version ?? '?'} -> ${version}`)
    else if (running.buildId !== buildId()) reasons.push(`build ${running.buildId ?? '?'} -> ${buildId()}`)
    if (home !== null && running.home !== home) reasons.push(`home ${running.home ?? '?'} -> ${home}`)
    return reasons.length ? reasons.join(', ') : null
  }

  /** Starts the daemon detached (it outlives the shell) unless it runs; resolves once it answers. */
  async function start() {
    const running = await answering()
    if (running) {
      assertOurs(running)
      return { ...running, started: false }
    }
    mkdirSync(config.logDir, { recursive: true })
    const out = openSync(logFile, 'a')
    const { command = process.execPath, args, cwd } = config.run
    /** @type {number | null} */
    let exited = null
    const child = spawnHidden(command, args, { cwd, detached: true, stdio: ['ignore', out, out] })
    closeSync(out)
    child.on('exit', (code) => (exited = code ?? -1))
    child.on('error', () => (exited = -1))
    child.unref()
    for (const end = Date.now() + timeoutMs; Date.now() < end; ) {
      await sleep(100)
      const answer = await health()
      if (answer && ours(answer)) return { ...answer, started: true }
      if (exited !== null) throw new Error(`the ${name} daemon exited at start (code ${exited}): see ${logFile}`)
    }
    throw new Error(`the ${name} daemon did not answer within ${timeoutMs / 1000} s: see ${logFile}`)
  }

  /** Stops the daemon and waits until its process is gone; its PID, or null when none ran. */
  async function stop() {
    const running = await answering()
    if (!running) return null
    assertOurs(running)
    await fetch(`${url()}/api/shutdown`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(2000),
    }).catch(() => {}) // it may close the connection while exiting
    for (const end = Date.now() + timeoutMs; Date.now() < end; ) {
      await sleep(100)
      if (!isAlive(running.pid) && (await probe()).state !== 'up') return running.pid
    }
    throw new Error(`the ${name} daemon (PID ${running.pid}) did not stop within ${timeoutMs / 1000} s: see ${logFile}`)
  }

  async function restart() {
    await stop()
    return start()
  }

  /**
   * Restarts a running daemon that runs another version or build, or serves another home (after an update or a
   * build: otherwise the old code keeps serving). Never starts one that is not running, nor touches one that is busy
   * or runs another checkout's code (a build in a worktree must not take the machine's daemon over: `restart` moves
   * it). Returns a line saying what it did, or null; for the CLI and the `postbuild` script.
   */
  async function restartIfStale() {
    const running = await health()
    if (!running) return null
    if (!ours(running)) return `port ${port()} is taken by the ${running.name} daemon (PID ${running.pid}): ${name} not restarted`
    if (otherCode(running)) return null
    const reason = staleReason(running)
    if (!reason) return null
    await stop()
    const started = await start()
    return `${name} daemon restarted (${reason}, PID ${started.pid})`
  }

  /** @typedef {import('./autostart.mjs').AutostartOptions} AutostartOptions */
  const autostart = {
    enabled: (/** @type {AutostartOptions} */ options = {}) => autostartEnabled(autostartSpec, options),
    enable: (/** @type {AutostartOptions} */ options = {}) => enableAutostart(autostartSpec, options),
    disable: (/** @type {AutostartOptions} */ options = {}) => disableAutostart(autostartSpec, options),
    /** The login item's file and content, written nowhere (tests). */
    entry: (/** @type {AutostartOptions} */ options = {}) => autostartEntry(autostartSpec, options),
  }

  // ---- daemon side -----------------------------------------------------------------------------------------------

  /** @type {{ startedAt: string, buildId: string, stop: (reason: string) => Promise<void> } | null} */
  let self = null

  /** This process's health (`/api/health`). */
  const healthBody = () =>
    /** @type {DaemonHealth} */ ({
      name,
      version,
      buildId: self?.buildId ?? buildId(),
      home,
      pid: process.pid,
      port: port(),
      startedAt: self?.startedAt ?? null,
      codeDir,
    })

  /**
   * In the daemon process, once it listens: announces it to porlocal, stops it on SIGINT / SIGTERM / SIGBREAK and
   * `/api/shutdown` (`onStop`, withdraw, exit 0), logs uncaught errors instead of dying. Returns its stop function.
   * @param {ReadyOptions} [options]
   */
  function ready({ onStop } = {}) {
    if (self) return self.stop
    /** @type {Promise<void> | null} */
    let stopping = null
    const stopSelf = (/** @type {string} */ reason) =>
      (stopping ??= (async () => {
        log(`stopping (${reason})`)
        try {
          await onStop?.()
        } catch (error) {
          log(`stop hook failed: ${/** @type {Error} */ (error).stack ?? error}`)
        }
        withdraw(name, process.pid)
        process.exit(0)
      })())
    self = { startedAt: new Date().toISOString(), buildId: buildId(), stop: stopSelf }
    const file = announce({
      ...healthBody(),
      buildId: self.buildId,
      startedAt: self.startedAt,
      url: url(),
      logFile,
      health: `${url()}/api/health`,
      shutdown: `${url()}/api/shutdown`,
    })
    log(`${version} (build ${self.buildId}) on ${url()}, PID ${process.pid}${home ? `, home ${home}` : ''}${file ? `, announced in ${file}` : ''}`)
    for (const signal of /** @type {const} */ (['SIGINT', 'SIGTERM', 'SIGBREAK'])) process.on(signal, () => void stopSelf(signal))
    process.on('exit', () => withdraw(name, process.pid))
    process.on('uncaughtException', (error) => log(`uncaught: ${error.stack ?? error.message}`))
    process.on('unhandledRejection', (error) => log(`unhandled rejection: ${/** @type {Error} */ (error)?.stack ?? error}`))
    return stopSelf
  }

  /** The `/api/shutdown` body; stops the daemon right after answering. */
  function shutdown() {
    const stopSelf = self?.stop
    setTimeout(() => (stopSelf ? void stopSelf('/api/shutdown') : process.exit(0)), 100)
    return { ok: true, pid: process.pid }
  }

  /**
   * Whether the request's `Host` names this daemon (`127.0.0.1:<port>`, `localhost:<port>`, `allowedHosts`): a web
   * page whose domain was rebound to 127.0.0.1 (DNS rebinding) sends its own domain, and is refused.
   * @param {import('node:http').IncomingMessage} req
   */
  function hostAllowed(req) {
    const host = (req.headers.host ?? '').toLowerCase()
    return [`127.0.0.1:${port()}`, `localhost:${port()}`, ...(config.allowedHosts ?? [])].some((h) => h.toLowerCase() === host)
  }

  /**
   * First in a node:http listener: refuses (403) any request whose `Host` is not this daemon's (DNS rebinding),
   * answers `GET /api/health` and `POST /api/shutdown`; true when it answered, false for the app's requests.
   * Shutdown wants a JSON content type: a web page can then only send it after a CORS preflight, which it never passes.
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:http').ServerResponse} res
   */
  function handle(req, res) {
    const path = (req.url ?? '').split('?')[0]
    const json = (/** @type {number} */ status, /** @type {unknown} */ body) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(body))
    }
    if (!hostAllowed(req)) json(403, { error: `host ${req.headers.host ?? '(none)'} not allowed` })
    else if (path === '/api/health' && req.method === 'GET') json(200, healthBody())
    else if (path === '/api/shutdown' && req.method === 'POST') {
      if (!String(req.headers['content-type']).startsWith('application/json')) json(415, { error: 'send a JSON body' })
      else json(200, shutdown())
    } else return false
    return true
  }

  /**
   * A daemon with no server of its own: listens on 127.0.0.1:port with the daemon routes and `handler`, then
   * `ready`. A taken port exits 1 (logged).
   * @param {ListenOptions} [options]
   * @returns {Promise<import('node:http').Server>}
   */
  function listen({ handler, onStop } = {}) {
    const server = createServer((req, res) => {
      if (handle(req, res)) return
      if (handler) return handler(req, res)
      res.writeHead(404, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: 'not found' }))
    })
    server.on('error', (error) => {
      const code = /** @type {NodeJS.ErrnoException} */ (error).code
      log(code === 'EADDRINUSE' ? `port ${port()} is taken (another ${name} daemon? \`status\`)` : `server error: ${error.message}`)
      process.exit(1)
    })
    return new Promise((resolve) =>
      server.listen(port(), '127.0.0.1', () => {
        ready({
          onStop: async () => {
            await onStop?.()
            server.closeAllConnections()
            server.close()
          },
        })
        resolve(server)
      }),
    )
  }

  return {
    name,
    version,
    logFile,
    port,
    url,
    log,
    buildId,
    codeDir,
    probe,
    health,
    staleReason,
    otherCode,
    start,
    stop,
    restart,
    restartIfStale,
    autostart,
    healthBody,
    ready,
    shutdown,
    hostAllowed,
    handle,
    listen,
  }
}

/** @typedef {ReturnType<typeof defineDaemon>} Daemon */
