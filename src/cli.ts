#!/usr/bin/env node
import { api, ApiError, daemonUp, ensureDaemon, ensureTray, stopTray, streamEvents, trayPid } from './client.js'
import { basename } from 'node:path'
import { daemon } from './daemonConfig.js'
import { DAEMON_COMMANDS, runDaemonCommand } from './my-stack/daemon/command.mjs'
import { openUrl } from './my-stack/daemon/proc.mjs'
import { traySupported } from './my-stack/daemon/tray.mjs'
import { DAEMON_URL, TRAY_LOG } from './paths.js'
import { installHelper } from './hosts/helper.js'
import { registerProject } from '@lxtzfr/wt'
import { readMsysParents } from './procs.js'
import { processId, resolveWorkspace } from './workspace.js'
import type { Lease, LocalNamesStatus, MachineResponse, Managed, PortHolder, ProjectPort, StateResponse, Zombie } from './api.js'
import { processLabel, projectView, slotLabel, targetLabel } from './projectView.js'
import { serviceUrl } from './urls.js'

const USAGE = `porlocal: leases ports, supervises dev servers, maps device ports (optional: projects run without it)

  porlocal run [<service>] [--keep-port] [--owner <pid>|none] [--grace <s>] [-f] [-- <cmd>]
  porlocal up                          every declared service of this checkout (package.json localDev.services)
  porlocal status [--json]             every checkout: branch, services, ports, links, what runs by hand
  porlocal ls [--json]                 processes, ports, owners
  porlocal stop|restart|keep|forget <service|id>      keep: no owner any more (runs until stopped)
  porlocal logs <service|id> [-f] [-n <lines>]
  porlocal ports [<port>] [--json]     the projects' ports: ok, free, moved, started by hand, taken by another app
  porlocal register [<dir>...]         add the repos to wt's map of projects (run and lease do it by themselves)
  porlocal zombies [--json] | kill <pid>  dev processes of these checkouts not run by porlocal (a pnpm dev by hand, left over)
  porlocal lease <service> [--new-port] | release <service>
  porlocal device bind <service|repo/service> --port <device port> [--device <serial>]
  porlocal device unbind --port <device port> [--device <serial>] | device ls
  porlocal dashboard | daemon ${DAEMON_COMMANDS}   autostart: daemon + tray at login
  porlocal tray [status|stop]          notification-area icon: daemon status, dashboard, services (Windows)
  porlocal hosts [install|uninstall]   local names (http://web-2.veezbot.localhost, no port): status, or install the
                                       helper writing them in the hosts file (one UAC prompt) so Node and .NET resolve them

  <cmd> may use {port}, {url}, {port:<repo>/<service>}, {url:<repo>/<service>}. The owner (default: the terminal,
  IDE or Claude Code session that ran porlocal) dying stops the process after --grace (30 s).`

interface Args {
  _: string[]
  flags: Record<string, string | true>
  cmd?: string
}

function parse(argv: string[]): Args {
  const dash = argv.indexOf('--')
  const own = dash >= 0 ? argv.slice(0, dash) : argv
  const args: Args = { _: [], flags: {}, cmd: dash >= 0 ? argv.slice(dash + 1).join(' ') : undefined }
  const valued = new Set(['owner', 'grace', 'n', 'port', 'device'])
  for (let i = 0; i < own.length; i++) {
    const a = own[i]!
    if (a.startsWith('-')) {
      const key = a.replace(/^-+/, '')
      args.flags[key] = valued.has(key) ? (own[++i] ?? '') : true
    } else args._.push(a)
  }
  return args
}

const fail = (message: string): never => {
  console.error(`porlocal: ${message}`)
  process.exit(1)
}

function here() {
  return resolveWorkspace(process.cwd())
}

/** `api` -> this checkout's api; anything with a `/` (`veezbot/workspace/db`, a full id) the daemon resolves. */
function toId(target: string | undefined): string {
  if (!target) fail('which service? (porlocal ls lists them)')
  return target!.includes('/') ? target! : processId(here().path, target!)
}

function defaultService(): string {
  const names = Object.keys(here().services)
  if (names.length === 1) return names[0]!
  return fail(names.length ? `which service: ${names.join(', ')}?` : 'no service declared here (package.json localDev.services): porlocal run <name> -- <cmd>')
}

function describe(p: Managed): string {
  const state = p.status === 'ready' ? 'ready' : p.status === 'starting' ? 'still starting (porlocal logs to follow)' : `${p.status}${p.exitCode != null ? ` (code ${p.exitCode})` : ''}`
  const head = `${p.name} on ${p.url ?? `http://localhost:${p.port}`}${p.url && !p.url.includes('://localhost:') ? ` (port ${p.port})` : ''}: ${state}, PID ${p.pid}, owner ${p.owner ? `${p.owner.name} (${p.owner.pid})` : 'none'}`
  return [head, ...(p.notes ?? []).map((note) => `  ${note}`)].join('\n')
}

async function follow(id: string, lines: number): Promise<void> {
  let first = true
  await streamEvents(`/api/logs/stream?id=${encodeURIComponent(id)}&tail=${lines}`, (event, text: string) => {
    // A reset after the first one: the log was rotated by a restart.
    process.stdout.write(event === 'reset' && !first ? `\n${text}` : text)
    first = false
  })
}

async function run(args: Args, service?: string): Promise<Managed> {
  const owner = args.flags.owner
  const p = await api<Managed>('/api/run', {
    cwd: process.cwd(),
    service: service ?? args._[1] ?? defaultService(),
    cmd: args.cmd,
    callerPid: process.pid,
    parentHints: readMsysParents(),
    ownerPid: owner === undefined ? undefined : owner === 'none' ? null : Number(owner),
    env: process.env,
    keepPort: !!args.flags['keep-port'],
    graceSec: args.flags.grace ? Number(args.flags.grace) : undefined,
  })
  console.log(describe(p))
  return p
}

/** The names in one line, and what is missing for `.env.local` to use them. */
function describeNames(n: LocalNamesStatus): string {
  const proxy = n.proxy.listening ? `proxy on 127.0.0.1:${n.proxy.port}` : `proxy down (${n.proxy.error ?? 'starting'})`
  const helper = {
    installed: n.hosts.inSync ? 'hosts file in step' : `hosts file not in step${n.hosts.error ? ` (${n.hosts.error})` : ' yet'}`,
    missing: 'hosts helper not installed (porlocal hosts install): browsers only',
    other: 'hosts helper installed for another porlocal home: browsers only',
    unsupported: `no hosts helper on ${process.platform}: browsers only`,
  }[n.hosts.helper]
  return `names: ${n.active ? 'on, .env.local URLs use them' : 'off, .env.local URLs use ports'}; ${proxy}; ${helper}${n.dashboard ? `; dashboard ${n.dashboard}` : ''}`
}

function holderLabel(h: PortHolder): string {
  return h.kind === 'porlocal' ? h.name : h.kind === 'daemon' ? `the ${h.name} daemon` : `${h.name} ${h.pid}`
}

function printTable(rows: string[][]): void {
  const widths = rows[0]!.map((_, i) => Math.max(...rows.map((r) => r[i]!.length)))
  for (const row of rows) console.log(row.map((c, i) => c.padEnd(widths[i]!)).join('  ').trimEnd())
}

async function main(): Promise<void> {
  const args = parse(process.argv.slice(2))
  const [command, sub] = args._
  if (!command || args.flags.help || args.flags.h) return console.log(USAGE)

  if (command === 'daemon') {
    const rest = sub ? args._.slice(1) : ['start']
    if (rest[0] === 'start') {
      const h = await ensureDaemon()
      return console.log(`porlocal daemon ${h.started ? 'started' : 'running'} on ${DAEMON_URL} (PID ${h.pid})`)
    }
    const wasUp = rest[0] === 'stop' && (await daemonUp())
    process.exitCode = await runDaemonCommand(daemon, rest).catch((err) => fail((err as Error).message))
    if (wasUp) console.log('what it launched keeps running')
    return
  }

  // The tray needs no daemon: it shows it down and starts it from its menu.
  if (command === 'tray') {
    const pid = trayPid()
    if (sub === 'status') return console.log(pid ? `running (PID ${pid}, log: ${TRAY_LOG})` : 'not running')
    if (sub === 'stop') return console.log(stopTray() ? 'stopped' : 'not running')
    if (sub) fail('tray [status|stop]')
    if (!traySupported()) fail(`the tray icon is Windows-only for now (no ${process.platform} host yet)`)
    return console.log(`tray running (PID ${await ensureTray()})`)
  }

  if (command === 'hosts' && (sub === 'install' || sub === 'uninstall')) {
    console.log(`porlocal: ${sub === 'install' ? 'installing' : 'removing'} the hosts helper: accept the Windows prompt (UAC)`)
    installHelper(sub === 'uninstall')
    console.log(sub === 'install' ? 'hosts helper installed: porlocal keeps the "# porlocal begin" block of the hosts file in step' : 'hosts helper and its hosts file block removed')
    if (await daemonUp()) console.log(describeNames(await api<LocalNamesStatus>('/api/names/recheck', {})))
    return
  }

  await ensureDaemon()
  switch (command) {
    case 'run': {
      const p = await run(args)
      if (args.flags.f || args.flags.follow) await follow(p.id, 50)
      return
    }
    case 'up': {
      const ws = here()
      const names = Object.entries(ws.services).filter(([, s]) => s.run).map(([n]) => n)
      if (!names.length) fail('no service with a run command here (package.json localDev.services)')
      for (const name of names) await run({ ...args, cmd: undefined }, name).catch((err) => console.error(`porlocal: ${name}: ${err.message}`))
      return
    }
    case 'hosts': {
      if (sub) fail('hosts [install|uninstall]')
      const n = (await api<StateResponse>('/api/state')).names
      if (args.flags.json) return console.log(JSON.stringify(n, null, 2))
      return console.log(describeNames(n))
    }
    case 'status': {
      const [state, machine] = await Promise.all([api<StateResponse>('/api/state'), api<MachineResponse>('/api/machine')])
      const groups = projectView(state, machine)
      if (args.flags.json) return console.log(JSON.stringify(groups, null, 2))
      console.log(describeNames(state.names))
      // A daemon of another checkout's older build has no registry yet.
      if (machine.daemons?.length) console.log(`daemons: ${machine.daemons.map((d) => `${d.name} :${d.port}${d.state && d.state !== 'running' ? ` (${d.state})` : ''}`).join(', ')}`)
      console.log('')
      if (!groups.length) return console.log('nothing known yet (porlocal run in a checkout)')
      const views = groups.flatMap((g) => g.checkouts)
      for (const { group, checkouts } of groups) {
        console.log(`${group.label}${group.workspace ? `  (workspace ${group.workspace})` : ''}${group.branch ? `  branch ${group.branch}` : ''}${group.issueUrl ? `  ${group.issueUrl}` : ''}`)
        for (const v of checkouts) {
          const c = v.checkout
          const slot = slotLabel(c, 'main checkout')
          console.log(`  ${c.remote?.slug ?? c.repo}${c.slot !== 1 ? ` (${c.label})` : ''}  ${slot}${c.branch && c.branch !== group.branch ? `  branch ${c.branch}` : ''}  ${c.path}`)
          const rows = [
            ...v.services.map((r) => [
              r.service,
              r.port === null ? '-' : String(r.port),
              r.hand?.length ? 'started by hand' : r.process ? r.process.status : 'not running',
              [
                r.host && state.names.proxy.listening ? serviceUrl(state.names, r.host, 0) : '',
                r.portState?.status === 'conflict' && r.portState.holder ? `port taken by ${holderLabel(r.portState.holder)}` : '',
                r.moved ? `moved from ${r.moved.port}` : '',
                r.hand?.length ? `PID ${r.hand.map((z) => z.pid).join(', ')}${r.hand.some((z) => z.orphan) ? ', orphan' : ''}, $ ${r.hand[0]!.cmd}` : '',
                r.process?.owner ? `owner ${r.process.owner.name} ${r.process.owner.pid}` : '',
                r.process ? `$ ${r.process.cmd}` : r.run ? `declared: ${r.run}` : '',
              ].filter(Boolean).join(', '),
            ]),
            ...v.hand.map((z) => [processLabel(z), z.ports.join(' ') || 'no port', 'external', `PID ${z.pid}${z.orphan ? ', orphan' : ''}, $ ${z.cmd}`]),
            ...c.uses.map((l) => {
              const leaves = !group.paths.includes(l.workspace)
              return [`${l.key} ->`, l.port ? String(l.port) : '-', l.status, `${targetLabel(views, l.workspace, l.service)}${leaves ? ' (out of this group)' : ''}${l.status === 'stale' ? `, .env.local has ${l.written ?? 'nothing'}` : ''}`]
            }),
            ...c.usedBy.map((u) => [`<- ${u.label}`, '', u.status, u.key]),
          ]
          if (rows.length) printTable(rows.map((r) => ['    ' + r[0], ...r.slice(1)]))
        }
        console.log('')
      }
      return
    }
    case 'ls':
    case 'ps': {
      const state = await api<StateResponse>('/api/state')
      if (args.flags.json) return console.log(JSON.stringify(state, null, 2))
      if (!state.processes.length) return console.log('nothing launched yet')
      printTable([
        ['name', 'port', 'status', 'pid', 'owner', 'checkout'],
        ...state.processes.map((p) => [
          p.name,
          String(p.port),
          p.status + (p.ownerLostAt ? ' (owner gone)' : ''),
          String(p.pid),
          p.owner ? `${p.owner.name} ${p.owner.pid}` : '-',
          p.workspace,
        ]),
      ])
      return
    }
    case 'stop':
    case 'restart':
    case 'keep':
    case 'forget': {
      const result = await api<Managed | null>(`/api/${command}`, { id: toId(sub) })
      return console.log(result && command !== 'forget' ? describe(result) : `${toId(sub)}: ${command}`)
    }
    case 'ports': {
      const all = await api<ProjectPort[]>('/api/ports')
      const ports = sub ? all.filter((p) => p.port === Number(sub)) : all
      if (args.flags.json) return console.log(JSON.stringify(ports, null, 2))
      if (!ports.length) return console.log(sub ? `${sub} is no port of the known projects` : 'no project port yet (porlocal run / lease)')
      const holder = (p: ProjectPort) => (!p.holder ? '-' : p.holder.kind === 'porlocal' ? `porlocal ${p.holder.name}` : p.holder.kind === 'daemon' ? `${p.holder.name} daemon` : `${p.holder.name} (PID ${p.holder.pid})`)
      printTable([
        ['port', 'status', 'service', 'held by', 'command'],
        ...ports.map((p) => [
          String(p.port),
          p.status === 'moved' ? `moved -> ${p.movedTo}` : p.status,
          p.expected ? `${basename(p.expected.workspace)}/${p.expected.service}` : '',
          holder(p),
          p.holder && 'cmd' in p.holder ? p.holder.cmd.slice(0, 60) : '',
        ]),
      ])
      return
    }
    case 'register': {
      for (const dir of args._.length > 1 ? args._.slice(1) : [process.cwd()]) {
        const { main } = resolveWorkspace(dir)
        registerProject(main)
        console.log(`registered ${main}`)
      }
      return
    }
    case 'zombies': {
      const zombies = await api<Zombie[]>('/api/zombies')
      if (args.flags.json) return console.log(JSON.stringify(zombies, null, 2))
      if (!zombies.length) return console.log('none: every dev process of these checkouts runs under porlocal')
      printTable([['pid', 'tree', 'name', 'ports', 'orphan', 'checkout', 'command'], ...zombies.map((z) => [String(z.pid), z.root === z.pid ? '' : `from ${z.root}`, z.name, z.ports.join(' ') || '-', z.orphan ? 'yes' : '', z.checkout, z.cmd.slice(0, 80)])])
      return console.log('\nporlocal kill <pid> stops one (its whole tree)')
    }
    case 'kill': {
      if (!sub) fail('porlocal kill <pid>   (a PID listed by porlocal zombies)')
      const z = await api<Zombie>('/api/kill', { pid: Number(sub) })
      return console.log(`killed PID ${z.pid}${z.root === z.pid ? '' : ` and its tree from PID ${z.root}`} (${z.name}, ${z.checkout})`)
    }
    case 'logs': {
      const id = toId(sub)
      const lines = Number(args.flags.n ?? 100)
      if (args.flags.f || args.flags.follow) return follow(id, lines)
      return console.log((await api<{ text: string }>(`/api/logs?id=${encodeURIComponent(id)}&tail=${lines}`)).text)
    }
    case 'lease': {
      const r = await api<{ port: number }>('/api/lease', { cwd: process.cwd(), service: sub ?? defaultService(), newPort: !!args.flags['new-port'] })
      return console.log(r.port)
    }
    case 'release': {
      const r = await api<Lease | null>('/api/release', { cwd: process.cwd(), service: sub ?? defaultService() })
      return console.log(r ? `released ${r.port}` : 'no lease')
    }
    case 'device': {
      const device = typeof args.flags.device === 'string' ? args.flags.device : 'all'
      if (sub === 'ls') {
        const s = await api<{ devices: string[]; bindings: Array<{ device: string; devicePort: number; hostPort?: number; service: string; workspace: string }>; adb: boolean }>('/api/state')
        if (!s.adb) console.log('adb not found (set ADB to its path)')
        console.log(`connected: ${s.devices.join(', ') || 'none'}`)
        for (const b of s.bindings) console.log(`  ${b.device}  localhost:${b.devicePort} -> host ${b.hostPort ?? '?'}  ${b.service}  ${b.workspace}`)
        return
      }
      if (!args.flags.port) fail('--port <device port> is required')
      if (sub === 'bind') {
        const ref = args._[2] ?? defaultService()
        const b = await api('/api/device/bind', { cwd: process.cwd(), ref, devicePort: Number(args.flags.port), device })
        return console.log(`bound ${device}: localhost:${b.devicePort} -> ${b.service} (${b.workspace}), re-applied on every reconnection`)
      }
      if (sub === 'unbind') {
        const removed = await api<unknown[]>('/api/device/unbind', { devicePort: Number(args.flags.port), device })
        return console.log(`${removed.length} binding(s) removed`)
      }
      return fail('device bind|unbind|ls')
    }
    case 'dashboard': {
      // Its name while the proxy serves it (http://porlocal.localhost), else the daemon's own address.
      const url = (await api<StateResponse>('/api/state')).names.dashboard ?? DAEMON_URL
      console.log(url)
      return openUrl(url)
    }
    default:
      fail(`unknown command "${command}"\n\n${USAGE}`)
  }
}

main().catch((err) => fail(err instanceof ApiError ? err.message : (err as Error).stack ?? String(err)))
