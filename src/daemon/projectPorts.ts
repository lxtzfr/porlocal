import type { DaemonInfo, Lease, PortHolder, ProjectPort, State, Zombie } from '../api.js'
import { ancestry, type ProcInfo } from '../procs.js'
import { isPorlocalProcess } from './zombies.js'

/**
 * The ports of the projects porlocal knows, each with who holds it: their leases (and the declared port of one that
 * moved), what porlocal runs, the dev processes of their checkouts started by hand, the other local daemons of the
 * registry. Not the rest of the machine.
 */
export function projectPorts(state: State, table: Map<number, ProcInfo>, listening: Map<number, number[]>, zombies: Zombie[], daemons: DaemonInfo[] = []): ProjectPort[] {
  const running = state.processes.filter((p) => p.status === 'starting' || p.status === 'ready')
  const byPid = new Map(running.map((p) => [p.pid, p]))
  const zombieByPid = new Map(zombies.map((z) => [z.pid, z]))
  const daemonByPid = new Map(daemons.map((d) => [d.pid, d]))
  const holders = new Map<number, number>()
  for (const [pid, ports] of listening) for (const port of ports) if (!holders.has(port)) holders.set(port, pid)

  // A managed PID can be a wrapper (`cmd /c`) with the listener under it.
  const holderOf = (port: number): PortHolder | null => {
    const pid = holders.get(port)
    if (pid === undefined) return null
    for (const p of ancestry(table, pid)) {
      const managed = byPid.get(p.pid)
      if (managed) return { kind: 'porlocal', id: managed.id, name: managed.name ?? managed.id, pid }
      if (isPorlocalProcess(p.cmd)) {
        const self = /[\\/]tray[\\/]/.test(p.cmd) ? 'tray' : 'daemon'
        return { kind: 'porlocal', id: self, name: self, pid }
      }
      const daemon = daemonByPid.get(p.pid)
      if (daemon) return { kind: 'daemon', name: daemon.name, pid }
    }
    const z = zombieByPid.get(pid)
    if (z) return { kind: 'zombie', pid, name: z.name, cmd: z.cmd, checkout: z.checkout }
    const proc = table.get(pid)
    return { kind: 'other', pid, name: proc?.name ?? '?', cmd: proc?.cmd ?? '' }
  }
  // A detached service (a container, `stopCmd`) has no PID of its own: whatever listens on its port while it runs is it.
  const isOwn = (h: PortHolder | null, l: Lease) =>
    running.some((p) => p.workspace === l.workspace && p.service === l.service && (p.stopCmd !== undefined ? h?.kind !== 'zombie' : h?.kind === 'porlocal' && p.id === h.id))
  const statusOf = (h: PortHolder | null, l: Lease): ProjectPort['status'] =>
    !h ? 'free' : isOwn(h, l) ? 'ok' : h.kind === 'zombie' ? 'hand' : 'conflict'

  const rows: ProjectPort[] = []
  const seen = new Set<number>()
  for (const l of state.leases) {
    const expected = { workspace: l.workspace, service: l.service }
    const holder = holderOf(l.port)
    rows.push({ port: l.port, status: statusOf(holder, l), expected, holder })
    seen.add(l.port)
    if (l.preferred != null && l.preferred !== l.port) {
      rows.push({ port: l.preferred, status: 'moved', expected, movedTo: l.port, holder: holderOf(l.preferred) })
      seen.add(l.preferred)
    }
  }
  // What runs without a lease: porlocal's own ports, a `run -- <cmd>`, a dev server started by hand.
  for (const p of running) {
    if (!seen.has(p.port)) rows.push({ port: p.port, status: 'ok', holder: holderOf(p.port) })
    seen.add(p.port)
  }
  for (const z of zombies) {
    for (const port of z.ports) {
      if (!seen.has(port)) rows.push({ port, status: 'hand', holder: holderOf(port) })
      seen.add(port)
    }
  }
  // Another local daemon on its own port: fine, never a conflict nor a process started by hand.
  for (const d of daemons) {
    const holder = holderOf(d.port)
    if (seen.has(d.port) || holder?.kind !== 'daemon') continue
    rows.push({ port: d.port, status: 'ok', holder })
    seen.add(d.port)
  }
  return rows.sort((a, b) => a.port - b.port)
}
