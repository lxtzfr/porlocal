// FILE GENERATED - DO NOT EDIT: copied from my-stack (daemon) by `my-stack update`; edit it in the my-stack repo.
/** @typedef {import('./daemon.mjs').Daemon} Daemon */

export const DAEMON_COMMANDS = 'start | stop | restart | status | restart-if-stale | autostart [on|off] | log'

/**
 * A CLI's `daemon <command>` for `daemon` (its own `run` stays the CLI's: it is the daemon's main). Prints with
 * `print`; returns the exit code (status: `notRunningCode` when not running, default 1).
 * @param {Daemon} daemon
 * @param {readonly string[]} args `['status']`, `['autostart', 'on']`
 * @param {{ print?: (line: string) => void, notRunningCode?: number }} [options]
 */
export async function runDaemonCommand(daemon, args, { print = console.log, notRunningCode = 1 } = {}) {
  const [command, arg] = args
  const what = `${daemon.name} daemon`
  switch (command) {
    case 'start': {
      const h = await daemon.start()
      print(h.started ? `${what} started on ${daemon.url()} (PID ${h.pid})` : `${what} already running on ${daemon.url()} (PID ${h.pid}, ${h.version})`)
      return 0
    }
    case 'stop': {
      const pid = await daemon.stop()
      print(pid === null ? `${what} not running` : `${what} stopped (PID ${pid})`)
      return 0
    }
    case 'restart': {
      const h = await daemon.restart()
      print(`${what} restarted on ${daemon.url()} (PID ${h.pid})`)
      return 0
    }
    case 'restart-if-stale': {
      const line = await daemon.restartIfStale()
      if (line) print(line)
      const h = line ? null : await daemon.health()
      const other = h && daemon.otherCode(h)
      if (other) print(`${what} runs ${other}, not ${daemon.codeDir}: left alone (\`restart\` moves it here)`)
      return 0
    }
    case 'status': {
      const probe = await daemon.probe()
      const autostart = `autostart ${daemon.autostart.enabled() ? 'on' : 'off'}, log ${daemon.logFile}`
      if (probe.state === 'busy') {
        print(`${what} busy on ${daemon.url()}: it took the connection but gave no health answer in time`)
        print(autostart)
        return 0
      }
      if (probe.state !== 'up') {
        print(probe.state === 'down' ? `${what} not running (${daemon.url()}), ${autostart}` : `${daemon.url()} is taken by a program that is not a daemon`)
        return probe.state === 'down' ? notRunningCode : 1
      }
      const h = probe.health
      if (h.name !== undefined && h.name !== daemon.name) {
        print(`${daemon.url()} is the ${h.name} daemon (PID ${h.pid}), not ${daemon.name}`)
        return 1
      }
      const other = daemon.otherCode(h)
      const stale = other ? null : daemon.staleReason(h)
      print(`${what} running on ${daemon.url()} (PID ${h.pid}) since ${h.startedAt ?? '?'}: ${h.version ?? '?'}, build ${h.buildId ?? '?'}${h.home ? `, home ${h.home}` : ''}`)
      if (other) print(`runs ${other}, not this code's ${daemon.codeDir}: \`restart\` moves it here`)
      if (stale) print(`stale (${stale}): \`restart\` it`)
      print(autostart)
      return 0
    }
    case 'autostart': {
      if (arg === 'on') print(`${what} starts at login: ${daemon.autostart.enable()}`)
      else if (arg === 'off') print(`${what} no longer starts at login (${daemon.autostart.disable()} removed)`)
      else print(`autostart ${daemon.autostart.enabled() ? 'on' : 'off'}`)
      return 0
    }
    case 'log':
      print(daemon.logFile)
      return 0
    default:
      throw new Error(`unknown daemon command "${command ?? ''}": ${DAEMON_COMMANDS}`)
  }
}
