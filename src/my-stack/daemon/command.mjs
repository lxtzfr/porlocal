// FILE GENERATED - DO NOT EDIT: copied from my-stack (daemon) by `my-stack update`; edit it in the my-stack repo.
import { DaemonError, defineDaemon } from './daemon.mjs'
import { envName } from './dev.mjs'
import { runDev } from './devRun.mjs'

/** @typedef {import('./daemon.mjs').Daemon} Daemon */
/** @typedef {import('./daemon.mjs').DaemonHealth} DaemonHealth */

export const DAEMON_COMMANDS = 'start | stop | restart | status | restart-if-stale | autostart [on|off] | log | dev'

/** Every daemon CLI's exit codes: `status` of a stopped daemon is `notRunning` (as LSB init scripts). */
export const EXIT = { ok: 0, error: 1, usage: 2, notRunning: 3 }

// What only acts on the daemon itself: no stale check first (it restarts, or stops, anyway).
const NO_STALE_CHECK = ['stop', 'restart', 'restart-if-stale', 'dev']

/**
 * @typedef {object} DaemonCommand
 * @property {string} usage `remote [on|off]`
 * @property {(args: string[]) => unknown} run its arguments after the verb; returns its exit code (default 0)
 */

/**
 * @typedef {object} CommandOptions
 * @property {() => unknown} [run] the daemon's main, for `run` (what `start` spawns detached)
 * @property {Record<string, DaemonCommand>} [commands] the daemon's own verbs, checked for staleness like the kit's
 * @property {(health: DaemonHealth) => unknown} [status] more of a running daemon's status (its jobs), printed by itself
 * @property {(line: string) => void} [print] what was asked (status, log path): default stdout
 * @property {(line: string) => void} [notice] what was done (started, restarted) and errors: default stderr
 */

/**
 * A CLI's `<name> daemon <command>`, the same verbs, output and exit codes for every daemon. Any command but `stop`,
 * `restart`, `dev` and `run` first restarts a daemon running stale code (`restartIfStale`), saying so. From another
 * checkout than the installed daemon's (or with `<NAME>_DEV=1`) they act on its dev instance; `dev` runs that one in
 * the foreground, restarted on every change. Errors are printed (a DaemonError's message, any other's stack):
 * returns the exit code (`EXIT`), never throws.
 * @param {Daemon} daemon
 * @param {readonly string[]} args `[]` (status), `['status']`, `['autostart', 'on']`
 * @param {CommandOptions} [options]
 */
export async function runDaemonCommand(daemon, args, options = {}) {
  const { print = console.log, notice = console.error } = options
  const [command = 'status', ...rest] = args
  const own = options.commands ?? {}
  const what = `${daemon.name} daemon`
  if (command === 'run' && options.run) {
    await daemon.prepare()
    await options.run()
    return EXIT.ok
  }
  const known = [...DAEMON_COMMANDS.split(' | ').map((c) => c.split(' ')[0]), ...Object.keys(own)]
  if (!known.includes(command)) {
    const usage = [DAEMON_COMMANDS, ...Object.values(own).map((c) => c.usage), ...(options.run ? ['run'] : [])].join(' | ')
    notice(`unknown daemon command "${command}": ${usage}`)
    return EXIT.usage
  }
  try {
    const gone = daemon.goneInstalled()
    if (gone) notice(gone)
    if (command === 'dev') {
      // From the installed checkout too: the dev instance of its code, beside the installed daemon.
      process.env[envName(daemon.config.name, 'DEV')] = '1'
      return await runDev(daemon.dev ? daemon : defineDaemon(daemon.config), { notice })
    }
    const restarted = NO_STALE_CHECK.includes(command) ? null : await daemon.restartIfStale()
    if (restarted) notice(restarted)
    const ownCommand = own[command]
    if (ownCommand) return Number((await ownCommand.run(rest)) ?? EXIT.ok)
    return await builtIn(daemon, command, rest[0], { ...options, print, notice, what })
  } catch (error) {
    notice(error instanceof DaemonError ? error.message : String(/** @type {Error} */ (error).stack ?? error))
    return EXIT.error
  }
}

/**
 * @param {Daemon} daemon
 * @param {string} command
 * @param {string | undefined} arg
 * @param {CommandOptions & { print: (line: string) => void, notice: (line: string) => void, what: string }} options
 */
async function builtIn(daemon, command, arg, { print, notice, what, status: moreStatus }) {
  const autostartLine = () => {
    if (daemon.dev) return `dev instance of ${daemon.dev.of} (installed: ${daemon.dev.installed ?? 'unknown'}), no autostart, log ${daemon.logFile}`
    const on = daemon.autostart.enabled()
    return `autostart ${on ? 'on' : 'off'}${on && !daemon.autostart.current() ? ' (outdated: `autostart on` rewrites it)' : ''}, log ${daemon.logFile}`
  }
  switch (command) {
    case 'start': {
      const h = await daemon.start()
      notice(h.started ? `${what} started on ${daemon.url()} (PID ${h.pid})` : `${what} running on ${daemon.url()} (PID ${h.pid}, ${h.version})`)
      return EXIT.ok
    }
    case 'stop': {
      const pid = await daemon.stop()
      notice(pid === null ? `${what} not running` : `${what} stopped (PID ${pid})`)
      return EXIT.ok
    }
    case 'restart': {
      const h = await daemon.restart()
      notice(`${what} restarted on ${daemon.url()} (PID ${h.pid})`)
      return EXIT.ok
    }
    case 'restart-if-stale': {
      const line = await daemon.restartIfStale()
      if (line) notice(line)
      const h = line ? null : await daemon.health()
      const other = h && daemon.otherCode(h)
      if (other) notice(`${what} runs ${other}, not ${daemon.codeDir}: left alone (\`restart\` moves it here)`)
      return EXIT.ok
    }
    case 'status': {
      const probe = await daemon.probe()
      if (probe.state === 'busy') {
        print(`${what} busy on ${daemon.url()}: it took the connection but gave no health answer in time`)
        print(autostartLine())
        return EXIT.ok
      }
      if (probe.state !== 'up') {
        print(probe.state === 'down' ? `${what} not running (${daemon.url()}), ${autostartLine()}` : `${daemon.url()} is taken by a program that is not a daemon`)
        return probe.state === 'down' ? EXIT.notRunning : EXIT.error
      }
      const h = probe.health
      if (h.name !== undefined && h.name !== daemon.name) {
        print(`${daemon.url()} is the ${h.name} daemon (PID ${h.pid}), not ${daemon.name}`)
        return EXIT.error
      }
      const other = daemon.otherCode(h)
      const stale = other ? null : daemon.staleReason(h)
      print(`${what} running on ${daemon.url()} (PID ${h.pid}) since ${h.startedAt ?? '?'}: ${h.version ?? '?'}, build ${h.buildId ?? '?'}${h.home ? `, home ${h.home}` : ''}`)
      if (other) print(`runs ${other}, not this code's ${daemon.codeDir}: \`restart\` moves it here`)
      if (stale) print(`stale (${stale}): \`restart\` it`)
      print(autostartLine())
      await moreStatus?.(h)
      return EXIT.ok
    }
    case 'autostart': {
      if (arg === 'on') {
        notice(`${what} starts at login: ${daemon.autostart.enable()}`)
        const h = await daemon.start()
        if (h.started) notice(`${what} started on ${daemon.url()} (PID ${h.pid})`)
      } else if (arg === 'off') notice(`${what} no longer starts at login (${daemon.autostart.disable()} removed)`)
      else if (arg === undefined) print(autostartLine())
      else throw new DaemonError('usage: daemon autostart [on|off]')
      return EXIT.ok
    }
    default:
      print(daemon.logFile)
      return EXIT.ok
  }
}
