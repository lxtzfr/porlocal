// FILE GENERATED - DO NOT EDIT: copied from my-stack (daemon) by `my-stack update`; edit it in the my-stack repo.
import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { autostartCurrent, autostartEnabled, autostartEntry, disableAutostart, enableAutostart } from './autostart.mjs'
import { buildIdOf } from './buildId.mjs'
import { createDaemonTray } from './daemonTray.mjs'
import { devInstance, envName, installedCode, resolveDevPort, samePath, writeInstalled } from './dev.mjs'
import { isAlive, spawnDaemon, spawnHidden } from './proc.mjs'
import { announce, porlocalHome, registryFile, withdraw } from './registry.mjs'

/** @typedef {import('./autostart.mjs').RunCommand} RunCommand */

/**
 * @typedef {object} DaemonConfig
 * @property {string} name lowercase `[a-z0-9-]`: log lines, registry and autostart file names
 * @property {string} [title] the name people read (the tray's tooltip and menu: `Porlocal`); default `name`
 * @property {string} version the running code's version (package.json)
 * @property {number | (() => number)} port on 127.0.0.1; a function when it comes from an env var or a config file
 * @property {string} [logDir] `daemon.log` goes there (a detached start appends the daemon's stdout and stderr to it);
 *   default `cacheDir(name)`, the same place for every daemon
 * @property {RunCommand} run the daemon process in the foreground (your CLI's `daemon run`): what `start` spawns detached
 * @property {RunCommand} [start] starts it detached and returns (your CLI's `daemon start`): what Windows runs at
 *   login; without one, `run` with its output appended to the log
 * @property {string | ((dev: import('./dev.mjs').DevInstance | null) => string)} [home] what this daemon serves (a
 *   folder): a daemon serving another one is stale; a function of its dev instance when a dev one keeps its own
 *   (`(dev) => dev ? dev.dir(base) : base`)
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
 * @property {RunCommand} [devBuild] a watcher rebuilding `buildFiles` (`tsc --watch`): `daemon dev` runs it beside the
 *   dev instance; without one, `daemon dev` restarts it on a change of the sources `buildFiles` lists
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
 * @property {boolean} [dev] a dev instance (`<name>@<branch>`) beside the installed daemon
 */

/**
 * What answers on the daemon's port: `up` (its health), `busy` (it took the connection but did not answer in time:
 * blocked, alive), `down` (connection refused or reset), `other` (an answer that is not a daemon's health).
 * @typedef {{ state: 'up', health: DaemonHealth } | { state: 'busy' | 'down' | 'other' }} Probe
 */

/**
 * @typedef {object} ReadyOptions
 * @property {() => void | Promise<void>} [onStop] the daemon's own cleanup (close its server, stop its jobs) on
 *   `/api/shutdown`, SIGINT, SIGTERM, the tray's Stop; the process exits after it (the kit stops the tray)
 * @property {import('./daemonTray.mjs').DaemonTrayOptions} [tray] its tray icon (Windows), started now and stopped
 *   with the daemon; `daemon.tray.show` fills it
 */

/**
 * @typedef {ReadyOptions & { handler?: import('node:http').RequestListener }} ListenOptions `handler`: every request
 *   but the daemon routes; default: 404
 */

/** A failure the user acts on (did not start, port taken): a CLI prints its message, not a stack. */
export class DaemonError extends Error {}

/**
 * Where every daemon's log goes: `$XDG_CACHE_HOME/<name>`, else `~/.cache/<name>`, on every OS.
 * @param {string} name
 */
export const cacheDir = (name) => join(process.env.XDG_CACHE_HOME || join(homedir(), '.cache'), name)

const sleep = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const RESTARTER = fileURLToPath(new URL('./restart.mjs', import.meta.url))
/** The exit code a dev instance under `daemon dev` asks its supervisor to start it again with (its tray's Restart). */
export const RESTART_EXIT = 75

/**
 * One local daemon: the CLI side (health, start, stop, restartIfStale, autostart) and the daemon side (ready,
 * routes, listen), from one config shared by both.
 * @param {DaemonConfig} config
 */
export function defineDaemon(config) {
  const { version } = config
  if (!/^[a-z0-9][a-z0-9-]*$/.test(config.name)) throw new Error(`daemon name "${config.name}": lowercase letters, digits and dashes only`)
  const firstArg = config.run.args[0]
  const codeDir = config.codeDir ?? (firstArg && isAbsolute(firstArg) ? dirname(firstArg) : null)
  const baseLogDir = config.logDir ?? cacheDir(config.name)
  const installedRecord = join(baseLogDir, 'installed.json')
  // Another checkout's code (or <NAME>_DEV=1): a dev instance beside the installed daemon, everything of its own.
  const dev = devInstance({ name: config.name, codeDir, recordFile: installedRecord })
  const name = dev?.name ?? config.name
  const title = dev ? `${config.title ?? config.name}@${dev.suffix}` : (config.title ?? config.name)
  const supervisor = dev ? Number(process.env[envName(config.name, 'DEV_SUPERVISOR')]) || null : null
  const stamp = config.logTimestamp === false ? () => '' : () => `${new Date().toISOString()} `
  const log = config.log ?? ((/** @type {string} */ line) => console.log(`${stamp()}[${name} daemon] ${line}`))
  const timeoutMs = config.timeoutMs ?? 5000
  const healthTimeoutMs = config.healthTimeoutMs ?? 3000
  const logDir = dev ? dev.dir(baseLogDir) : baseLogDir
  const logFile = join(logDir, 'daemon.log')
  /** @type {number | null} */
  let devPort = dev ? Number(process.env[envName(config.name, 'DEV_PORT')]) || null : null
  const port = () => {
    if (!dev) return typeof config.port === 'function' ? config.port() : config.port
    if (devPort === null) throw new DaemonError(`${name}: no port chosen yet (\`await daemon.prepare()\` first)`)
    return devPort
  }
  const url = () => `http://127.0.0.1:${port()}`
  const home = (typeof config.home === 'function' ? config.home(dev) : config.home) ?? null
  const buildId = () => (config.buildFiles?.length ? buildIdOf(config.buildFiles) : version)
  /** @type {import('./autostart.mjs').AutostartSpec} */
  const autostartSpec = { name, run: config.run, start: config.start, logFile, label: config.autostartLabel }

  // ---- CLI side --------------------------------------------------------------------------------------------------

  /**
   * Chooses a dev instance's port, once (the installed daemon's comes from its config): every call reaching the
   * daemon does it first; a project reading `port()` itself before any of them awaits it. Resolves the port.
   */
  async function prepare() {
    // What it spawns (`start`, the tray's Restart) is the same dev instance, whatever made this one dev.
    if (dev) process.env[envName(config.name, 'DEV')] = '1'
    if (!dev || devPort !== null) return port()
    const ours = async (/** @type {number} */ p) => {
      try {
        const res = await fetch(`http://127.0.0.1:${p}/api/health`, { signal: AbortSignal.timeout(healthTimeoutMs) })
        return (await res.json())?.name === name
      } catch (error) {
        return /** @type {Error} */ (error).name === 'TimeoutError'
      }
    }
    devPort = (await resolveDevPort({ dev, stateFile: join(logDir, 'instance.json'), codeDir, ours })).port
    return devPort
  }

  /**
   * What answers on the port. A timeout is `busy`, never `down`: a daemon blocked for a few seconds (a long scan)
   * must not be started twice, nor reported stopped.
   * @param {boolean} [retry]
   * @returns {Promise<Probe>}
   */
  async function probe(retry = true) {
    await prepare()
    try {
      const res = await fetch(`${url()}/api/health`, { signal: AbortSignal.timeout(healthTimeoutMs) })
      const body = res.ok ? await res.json().catch(() => null) : null
      return body && typeof body === 'object' && !Array.isArray(body) ? { state: 'up', health: /** @type {DaemonHealth} */ (body) } : { state: 'other' }
    } catch (error) {
      // Anything but a timeout (refused, reset) means no daemon there.
      const { name: kind } = /** @type {Error} */ (error)
      if (kind === 'TimeoutError' || kind === 'AbortError') return { state: 'busy' }
      // Once more: fetch reuses a kept-alive socket, reset when the daemon it reached has stopped since.
      return retry ? probe(false) : { state: 'down' }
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
    throw new DaemonError(p.state === 'busy'
      ? `the ${name} daemon on port ${port()} is busy (no health answer for ${timeoutMs / 1000} s): see ${logFile}`
      : `port ${port()} is taken by a program that is not a daemon`)
  }

  /**
   * Where the running daemon's code runs from when it is another checkout's or install's than this code's, else
   * null (this one, or unknown: a daemon older than the field counts as this one).
   * @param {DaemonHealth} running
   */
  const otherCode = (running) => (running.codeDir && codeDir && !samePath(running.codeDir, codeDir) ? running.codeDir : null)

  // A daemon older than the kit answers no name: it counts as ours (and stale, its build id missing).
  const ours = (/** @type {DaemonHealth} */ h) => h.name === undefined || h.name === name
  const assertOurs = (/** @type {DaemonHealth} */ h) => {
    if (!ours(h)) throw new DaemonError(`port ${port()} is taken by the ${h.name} daemon (PID ${h.pid}), not ${name}`)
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
    /** @type {number | null} */
    let exited = null
    const child = spawnDaemon(config.run, logFile)
    child.on('exit', (code) => (exited = code ?? -1))
    child.on('error', () => (exited = -1))
    for (const end = Date.now() + timeoutMs; Date.now() < end; ) {
      await sleep(100)
      const answer = await health()
      if (answer && ours(answer)) return { ...answer, started: true }
      if (exited !== null) throw new DaemonError(`the ${name} daemon exited at start (code ${exited}): see ${logFile}`)
    }
    throw new DaemonError(`the ${name} daemon did not answer within ${timeoutMs / 1000} s: see ${logFile}`)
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
    throw new DaemonError(`the ${name} daemon (PID ${running.pid}) did not stop within ${timeoutMs / 1000} s: see ${logFile}`)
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

  /**
   * Restarts a stale daemon, then starts it unless it runs: what a CLI command that needs the daemon calls first.
   * Resolves its health, `started`, and `restarted` (the line saying why, or null).
   */
  async function ensure() {
    const restarted = await restartIfStale()
    const h = await start()
    return { ...h, started: h.started || restarted !== null, restarted }
  }

  /** Whether this daemon runs: it answers as itself (or as one older than the kit), or is busy. */
  async function running() {
    const p = await probe()
    return p.state === 'busy' || (p.state === 'up' && ours(p.health))
  }

  /**
   * One call to the daemon's JSON API: GET without `body`, POST with it as JSON. Throws a DaemonError with the
   * daemon's `{ error }` on a failed status.
   * @param {string} path
   * @param {unknown} [body]
   * @param {{ timeoutMs?: number }} [options] default: no timeout (an action may take long)
   * @returns {Promise<any>}
   */
  async function request(path, body, { timeoutMs: limit } = {}) {
    await prepare()
    const init = body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }
    const res = await fetch(`${url()}${path}`, { ...init, signal: limit ? AbortSignal.timeout(limit) : undefined })
    const data = await res.json().catch(() => null)
    if (!res.ok) throw new DaemonError(data?.error ?? `HTTP ${res.status} from ${path}`)
    return data
  }

  /** @typedef {import('./autostart.mjs').AutostartOptions} AutostartOptions */
  const noDevAutostart = () => {
    throw new DaemonError(`${name} is a dev instance: it never starts at login (the installed ${config.name} does)`)
  }
  // A dev instance has no login item: the installed daemon's is never read nor written from it.
  const autostart = {
    enabled: (/** @type {AutostartOptions} */ options = {}) => !dev && autostartEnabled(autostartSpec, options),
    /** Whether the login item holds what `enable` writes now (false: an older format or command, or none). */
    current: (/** @type {AutostartOptions} */ options = {}) => !dev && autostartCurrent(autostartSpec, options),
    enable: (/** @type {AutostartOptions} */ options = {}) => (dev ? noDevAutostart() : enableAutostart(autostartSpec, options)),
    disable: (/** @type {AutostartOptions} */ options = {}) => (dev ? noDevAutostart() : disableAutostart(autostartSpec, options)),
    /** The login item's file and content, written nowhere (tests). */
    entry: (/** @type {AutostartOptions} */ options = {}) => autostartEntry(autostartSpec, options),
  }

  // ---- daemon side -----------------------------------------------------------------------------------------------

  /** @type {{ startedAt: string, buildId: string, stop: (reason: string, code?: number) => Promise<void> } | null} */
  let self = null

  /**
   * Stops this daemon and starts it again from its `run` command (new code included): a restarter process waits for
   * this PID to be gone, then starts it as `start` does. From the daemon itself (its tray's Restart).
   */
  function restartSelf() {
    log('restarting')
    // Under `daemon dev`: its supervisor starts it again, keeping its output in the terminal.
    if (supervisor) return void self?.stop('restart', RESTART_EXIT)
    spawnHidden(process.execPath, [RESTARTER, String(process.pid), JSON.stringify({ run: config.run, logFile })], {
      detached: true,
      stdio: 'ignore',
    }).unref()
    void self?.stop('restart')
  }

  const tray = createDaemonTray({ name, title, url, logFile, log, dev: !!dev, restart: restartSelf, stop: () => void shutdown() })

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
      dev: !!dev,
    })

  /**
   * In the daemon process, once it listens: announces it to porlocal, starts its tray, stops it on SIGINT / SIGTERM /
   * SIGBREAK and `/api/shutdown` (`onStop`, tray, withdraw, exit 0), logs uncaught errors instead of dying. Returns
   * its stop function.
   * @param {ReadyOptions} [options]
   */
  function ready({ onStop, tray: trayOptions } = {}) {
    if (self) return self.stop
    /** @type {Promise<void> | null} */
    let stopping = null
    const stopSelf = (/** @type {string} */ reason, code = 0) =>
      (stopping ??= (async () => {
        log(`stopping (${reason})`)
        try {
          await onStop?.()
        } catch (error) {
          log(`stop hook failed: ${/** @type {Error} */ (error).stack ?? error}`)
        }
        tray.stop()
        withdraw(name, process.pid)
        process.exit(code)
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
    if (!file && existsSync(porlocalHome())) log(`not announced: another ${name} daemon holds ${registryFile(name)}`)
    if (dev) log(`dev instance of ${config.name} (installed: ${dev.installed ?? 'unknown'})${supervisor ? `, under \`daemon dev\` (PID ${supervisor})` : ''}`)
    // The installed daemon is the last non-dev one that ran: another checkout's code tells itself a dev instance by it.
    else if (codeDir) writeInstalled(installedRecord, codeDir)
    // Its `daemon dev` killed (a terminal closed): never left running on its own.
    if (supervisor) setInterval(() => isAlive(supervisor) || void stopSelf('daemon dev ended'), 2000).unref()
    for (const signal of /** @type {const} */ (['SIGINT', 'SIGTERM', 'SIGBREAK'])) process.on(signal, () => void stopSelf(signal))
    process.on('exit', () => withdraw(name, process.pid))
    process.on('uncaughtException', (error) => log(`uncaught: ${error.stack ?? error.message}`))
    process.on('unhandledRejection', (error) => log(`unhandled rejection: ${/** @type {Error} */ (error)?.stack ?? error}`))
    if (trayOptions) tray.start(trayOptions)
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
   * First in a node:http listener: refuses any request whose `Host` is not this daemon's (403: DNS rebinding) and any
   * write (not GET / HEAD) without a JSON content type (415: a web page can then only send it after a CORS
   * preflight, which it never passes), answers `GET /api/health` and `POST /api/shutdown`; true when it answered,
   * false for the app's requests.
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:http').ServerResponse} res
   */
  function handle(req, res) {
    const path = (req.url ?? '').split('?')[0]
    const json = (/** @type {number} */ status, /** @type {unknown} */ body) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(body))
    }
    const read = req.method === 'GET' || req.method === 'HEAD'
    if (!hostAllowed(req)) json(403, { error: `host ${req.headers.host ?? '(none)'} not allowed` })
    else if (!read && !String(req.headers['content-type']).startsWith('application/json')) json(415, { error: 'send a JSON body' })
    else if (path === '/api/health' && read) json(200, healthBody())
    else if (path === '/api/shutdown' && req.method === 'POST') json(200, shutdown())
    else return false
    return true
  }

  /**
   * A daemon with no server of its own: listens on 127.0.0.1:port with the daemon routes and `handler`, then
   * `ready`. A taken port exits 1 (logged).
   * @param {ListenOptions} [options]
   * @returns {Promise<import('node:http').Server>}
   */
  async function listen({ handler, onStop, tray: trayOptions } = {}) {
    await prepare()
    const server = createServer((req, res) => {
      if (handle(req, res)) return
      if (handler) return handler(req, res)
      res.writeHead(404, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: 'not found' }))
    })
    exitOnServerError(server)
    return new Promise((resolve) =>
      server.listen(port(), '127.0.0.1', () => {
        ready({
          onStop: async () => {
            await onStop?.()
            server.closeAllConnections()
            server.close()
          },
          tray: trayOptions,
        })
        resolve(server)
      }),
    )
  }

  /**
   * A daemon with its own server: a listen error (its port taken) is logged and exits 1, as `listen` does.
   * @param {import('node:net').Server} server
   */
  function exitOnServerError(server) {
    server.on('error', (error) => {
      const code = /** @type {NodeJS.ErrnoException} */ (error).code
      log(code === 'EADDRINUSE' ? `port ${port()} is taken (another ${name} daemon? \`status\`)` : `server error: ${error.stack ?? error.message}`)
      process.exit(1)
    })
  }

  /**
   * What to do when the installed daemon's code folder no longer exists (a worktree removed after a trial `restart`
   * there), else null.
   */
  function goneInstalled() {
    const { gone } = installedCode(config.name, installedRecord)
    return gone
      ? `the installed ${config.name} daemon runs from ${gone}, which no longer exists: \`daemon restart\` from the checkout to install moves it back (${envName(config.name, 'DEV')}=0 when that checkout reads as a dev one)`
      : null
  }

  return {
    name,
    title,
    version,
    config,
    dev,
    home,
    prepare,
    goneInstalled,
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
    ensure,
    running,
    request,
    autostart,
    healthBody,
    ready,
    shutdown,
    restartSelf,
    tray,
    hostAllowed,
    handle,
    listen,
    exitOnServerError,
  }
}

/** @typedef {ReturnType<typeof defineDaemon>} Daemon */
