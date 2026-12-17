// Pure (no node import): the dashboard bundles it as well as the CLI.
import type { Checkout, Lease, MachineResponse, ProjectGroup, ProjectPort, StateResponse, Zombie } from './api.js'

export type Proc = StateResponse['processes'][number]

/** A service of a checkout: what porlocal runs or leases for it, and what is on its ports. */
export interface ServiceRow {
  service: string
  /** Its port while it runs, by porlocal or by hand; null otherwise (a lease or a declared port is only reserved). */
  port: number | null
  /** Its declared `run` command: a stopped service can be started. */
  run?: string
  process?: Proc
  lease?: Lease
  /** Its current port as the machine sees it (ok, free, conflict…). */
  portState?: ProjectPort
  /** Its declared port, taken by something else: it got `port` instead. */
  moved?: ProjectPort
  /** Started by hand on its port while porlocal runs nothing for it: it is this service, not another row. */
  hand?: Zombie[]
  /** Its local host name, if it is an HTTP service. */
  host?: string
}

export interface CheckoutView {
  checkout: Checkout
  services: ServiceRow[]
  /** Dev processes of this checkout started by hand. */
  hand: Zombie[]
}

const basename = (path: string) => path.split('/').pop() ?? path

/** git-slot's `MAIN` (the main checkout's slot number): the dashboard bundles this file, it can't import git-slot (node). */
export const MAIN_SLOT = 0

/** `main`, `slot 1`, `slot 1 (free)`, `outside slots`. */
export const slotLabel = (c: Pick<Checkout, 'slot' | 'free'>, main = 'main') =>
  c.slot === MAIN_SLOT ? main : c.slot !== null ? `slot ${c.slot}${c.free ? ' (free)' : ''}` : 'outside slots'

// The state feed (1 s) can show a checkout before the machine feed (5 s) knows it.
const bare = (path: string): Checkout => ({ path, repo: basename(path), slot: null, free: false, slotActions: false, label: basename(path), remote: null, branch: null, issueUrl: null, declared: [], hosts: {}, uses: [], usedBy: [] })

/** Everything porlocal knows, checkout by checkout. */
export function checkoutViews(state: StateResponse, machine: MachineResponse | undefined): CheckoutView[] {
  const list = [...(machine?.checkouts ?? [])]
  const known = new Set(list.map((c) => c.path))
  for (const x of [...state.processes, ...state.leases]) {
    if (!known.has(x.workspace)) {
      list.push(bare(x.workspace))
      known.add(x.workspace)
    }
  }
  const ports = machine?.ports ?? []
  const portRow = (workspace: string, service: string, status: (s: ProjectPort['status']) => boolean) =>
    ports.find((p) => p.expected?.workspace === workspace && p.expected.service === service && status(p.status))

  return list.map((checkout) => {
    const zombies = (machine?.zombies ?? []).filter((z) => z.checkout === checkout.path)
    const rows = new Map<string, ServiceRow>()
    for (const lease of state.leases.filter((l) => l.workspace === checkout.path)) rows.set(lease.service, { service: lease.service, port: null, lease })
    for (const p of state.processes.filter((x) => x.workspace === checkout.path)) {
      rows.set(p.service, { ...rows.get(p.service), service: p.service, port: null, process: p })
    }
    for (const d of checkout.declared) rows.set(d.service, { ...(rows.get(d.service) ?? { service: d.service, port: null }), run: d.run })
    for (const row of rows.values()) {
      if (checkout.hosts[row.service]) row.host = checkout.hosts[row.service]
      row.portState = portRow(checkout.path, row.service, (s) => s !== 'moved')
      // A port only while something runs on it, whoever started it (porlocal, or by hand).
      const up = row.process && (row.process.status === 'starting' || row.process.status === 'ready')
      row.port = up ? row.process!.port : row.portState?.status === 'hand' ? row.portState.port : null
      if (!up && row.port !== null) row.hand = zombies.filter((z) => z.ports.includes(row.port!))
      row.moved = portRow(checkout.path, row.service, (s) => s === 'moved')
    }
    return {
      checkout,
      services: [...rows.values()].sort((a, b) => a.service.localeCompare(b.service)),
      hand: zombies.filter((z) => ![...rows.values()].some((r) => r.hand?.includes(z))),
    }
  })
}

export interface GroupView {
  group: ProjectGroup
  checkouts: CheckoutView[]
}

/** The dashboard's and `porlocal status`'s one view: checkouts within their group (linked checkouts). */
export function projectView(state: StateResponse, machine: MachineResponse | undefined): GroupView[] {
  const views = checkoutViews(state, machine)
  const byPath = new Map(views.map((v) => [v.checkout.path, v]))
  const placed = new Set<string>()
  const groups: GroupView[] = (machine?.groups ?? []).map((group) => ({
    group,
    checkouts: group.paths.flatMap((p) => {
      const v = byPath.get(p)
      if (v) placed.add(p)
      return v ? [v] : []
    }),
  }))
  // A checkout the machine feed doesn't know yet: alone until its next snapshot.
  for (const v of views.filter((x) => !placed.has(x.checkout.path))) {
    const c = v.checkout
    groups.push({ group: { id: c.path, kind: 'solo', workspace: null, name: c.repo, project: null, label: c.label, branch: c.branch, issueUrl: c.issueUrl, paths: [c.path] }, checkouts: [v] })
  }
  return groups.filter((g) => g.checkouts.length)
}

/** `server-2/api`: a link's target named as the checkouts list names it; `web` alone when the service bears its repo's name. */
export const targetLabel = (views: CheckoutView[], workspace: string, service: string) => {
  const c = views.find((v) => v.checkout.path === workspace)?.checkout
  const label = c?.label ?? basename(workspace)
  return service === (c?.repo ?? basename(workspace)) ? label : `${label}/${service}`
}

/** The group a checkout is in: a link leaving it (a slot using a main checkout) is worth flagging. */
export const groupOf = (groups: GroupView[], path: string) => groups.find((g) => g.group.paths.includes(path))?.group

/**
 * What a process started outside porlocal is, from its command line: `vite dev`, `brain daemon run`,
 * `dist/src/main`; the executable's name when nothing better shows.
 */
export function processLabel(z: Pick<Zombie, 'name' | 'cmd' | 'checkout'>): string {
  const args = (z.cmd.match(/"[^"]*"|\S+/g) ?? []).map((a) => a.replace(/^"+|"+$/g, '').replace(/\\/g, '/')).filter(Boolean)
  // Skip the executable, a `cmd /c`, and the runtime's own flags.
  let i = 1
  while (i < args.length && (args[i]!.startsWith('-') || /^\/[a-z]$/i.test(args[i]!))) i++
  const target = args[i]
  if (!target) return z.name
  const words = args.slice(i + 1).filter((a) => !a.startsWith('-') && !a.includes('/')).slice(0, 2)
  const pkg = /node_modules\/(?:\.bin\/\/?\.\.\/)?((?:@[^/]+\/)?[^/]+)/.exec(target)
  if (pkg) return [pkg[1], ...words].join(' ')
  if (!target.includes('/')) return [z.name.replace(/\.exe$/i, ''), target, ...words].join(' ')
  const root = z.checkout.replace(/\/$/, '') + '/'
  const inside = target.toLowerCase().startsWith(root.toLowerCase()) ? target.slice(root.length) : basename(target)
  // `bin/brain.mjs`: the tool's name; a deeper path stays a path.
  const file = /^(?:bin\/)?([^/]+)\.(?:m?js|cjs|ts|cmd|bat|ps1)$/.exec(inside)
  return [file ? file[1] : inside, ...words].join(' ')
}
