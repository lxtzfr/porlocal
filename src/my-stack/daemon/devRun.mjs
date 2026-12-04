// FILE GENERATED - DO NOT EDIT: copied from my-stack (daemon) by `my-stack update`; edit it in the my-stack repo.
import { appendFileSync, existsSync, mkdirSync, statSync, watch } from 'node:fs'
import { basename, dirname } from 'node:path'
import { RESTART_EXIT } from './daemon.mjs'
import { envName } from './dev.mjs'
import { rotateLog, spawnHidden } from './proc.mjs'

// `daemon dev`: the dev instance in the foreground, started again on every change of its build (`buildFiles`): its
// sources for a daemon without a build, the build's output while `devBuild` (`tsc --watch`) rebuilds it alongside.

/** @typedef {import('./daemon.mjs').Daemon} Daemon */
/** @typedef {import('node:child_process').ChildProcess} ChildProcess */

const DEBOUNCE_MS = 400

/**
 * Runs `daemon` (a dev instance) until it stops by itself (its `stop`, the tray's Stop) or this process is
 * interrupted; resolves the exit code.
 * @param {Daemon} daemon
 * @param {{ notice: (line: string) => void }} io
 * @returns {Promise<number>}
 */
export async function runDev(daemon, { notice }) {
  const { config } = daemon
  const port = await daemon.prepare()
  const say = (/** @type {string} */ line) => notice(`[${daemon.name} dev] ${line}`)
  const running = await daemon.health()
  if (running?.name === daemon.name) {
    say(`stopping the detached ${daemon.name} (PID ${running.pid}) to run it here`)
    await daemon.stop()
  }
  mkdirSync(dirname(daemon.logFile), { recursive: true })
  rotateLog(daemon.logFile)
  const env = { ...process.env, [envName(config.name, 'DEV')]: '1', [envName(config.name, 'DEV_SUPERVISOR')]: String(process.pid) }

  /** @type {ChildProcess | null} */
  let build = null
  if (config.devBuild) {
    const { command = process.execPath, args, cwd } = config.devBuild
    say(`build watcher: ${[command, ...args].join(' ')}`)
    build = spawnHidden(command, args, { cwd, env, stdio: ['ignore', 'inherit', 'inherit'] })
    build.on('error', (error) => say(`build watcher failed: ${error.message}`))
  }

  /** @type {ChildProcess | null} */
  let child = null
  let builtWith = ''
  let restarting = false
  let ending = false
  /** @type {(code: number) => void} */
  let finish = () => {}
  const done = new Promise((resolve) => (finish = resolve))

  const tee = (/** @type {Buffer} */ chunk, /** @type {NodeJS.WriteStream} */ out) => {
    out.write(chunk)
    try {
      appendFileSync(daemon.logFile, chunk)
    } catch {} // the log is a copy: the terminal has it
  }

  function spawnChild() {
    const { command = process.execPath, args, cwd } = config.run
    builtWith = daemon.buildId()
    const proc = spawnHidden(command, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] })
    proc.stdout?.on('data', (chunk) => tee(chunk, process.stdout))
    proc.stderr?.on('data', (chunk) => tee(chunk, process.stderr))
    proc.on('exit', (code) => {
      if (child === proc) child = null
      if (ending) return finish(0)
      if (restarting) return
      if (code === RESTART_EXIT) return void restart('restart asked')
      // Stopped on purpose (`daemon stop`, the tray's Stop): this ends too. A crash waits for the next change.
      if (code === 0) return void end(0)
      say(`exited (code ${code}): it starts again on the next change`)
    })
    child = proc
    say(`started on http://127.0.0.1:${port} (PID ${proc.pid}, build ${builtWith}), log ${daemon.logFile}`)
  }

  /** Stops the running child: its /api/shutdown, else a kill. */
  async function stopChild() {
    const proc = child
    if (!proc || proc.exitCode !== null) return
    const exited = new Promise((resolve) => proc.once('exit', resolve))
    try {
      await daemon.stop()
    } catch {
      proc.kill()
    }
    await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 5000))])
    if (proc.exitCode === null) proc.kill()
  }

  /** @param {string} why */
  async function restart(why) {
    if (restarting || ending) return
    restarting = true
    say(`restarting (${why})`)
    await stopChild()
    restarting = false
    if (!ending) spawnChild()
  }

  /** @param {number} code */
  async function end(code) {
    if (ending) return
    ending = true
    for (const w of watchers) w.close()
    build?.kill()
    if (child) await stopChild()
    finish(code)
  }

  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer
  const changed = () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      const id = daemon.buildId()
      if (id === builtWith && child) return
      void restart(`build ${builtWith} -> ${id}`)
    }, DEBOUNCE_MS)
  }
  const watchers = (config.buildFiles ?? []).flatMap((path) => {
    try {
      if (existsSync(path) && statSync(path).isDirectory()) {
        return [watch(path, { recursive: true }, (_, file) => !String(file ?? '').split(/[\\/]/).includes('node_modules') && changed())]
      }
      const name = basename(path)
      return [watch(dirname(path), (_, file) => file === name && changed())]
    } catch (error) {
      say(`cannot watch ${path}: ${/** @type {Error} */ (error).message}`)
      return []
    }
  })
  if (!watchers.length) say('no buildFiles to watch: it runs without restarting on changes')

  for (const signal of /** @type {const} */ (['SIGINT', 'SIGTERM', 'SIGBREAK'])) process.on(signal, () => void end(0))
  spawnChild()
  return done
}
