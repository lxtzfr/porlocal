// What the daemon's JSON API answers, shared by the daemon, the CLI and the dashboard: types only (the dashboard
// bundle must not pull node code in).

export interface Lease {
  workspace: string
  service: string
  port: number
  /** The port git-slot would give it; differs when that one was taken. */
  preferred?: number
}

export interface Binding {
  workspace: string
  service: string
  devicePort: number
  /** A device serial, or `all`. */
  device: string
}

export interface Owner {
  pid: number
  name: string
}

export type Status = 'starting' | 'ready' | 'exited' | 'stopped'

export interface Managed {
  /** `<checkout path>#<service>` (`processId`): unique, stable; the API and the CLI take it, or `name`. */
  id: string
  workspace: string
  /** The checkout's shortest unique path tail (`shortLabels`): `workspace`, `veezbot/workspace`. */
  label: string
  /** What people read: `<label>/<service>`. */
  name: string
  service: string
  port: number
  cmd: string
  /** A detached service (a container): `cmd` starts it and returns, this stops it. */
  stopCmd?: string
  pid: number
  owner: Owner | null
  ownerLostAt?: number
  graceMs: number
  status: Status
  exitCode?: number | null
  stopReason?: string
  startedAt: number
  logFile: string
  /** Declares no port (a watcher): ready once started, never waited on a port. */
  portless?: boolean
  adopted?: boolean
  /** Top of the dev command's process tree (a watcher outlives the server it restarts under it). */
  root?: number
  /** What the run did beyond starting it (a port move, dependents restarted): in the API answer, never persisted. */
  notes?: string[]
  /** Where a browser opens it: `http://<host>` while the proxy serves its name, else `http://localhost:<port>`; in the API answer only. */
  url?: string
}

export interface State {
  leases: Lease[]
  bindings: Binding[]
  processes: Managed[]
}

export interface Zombie {
  pid: number
  name: string
  cmd: string
  ports: number[]
  /** The checkout its command line (or an ancestor's) runs from. */
  checkout: string
  /** The top of its dev tree (`pnpm start:dev` above a watcher above the server): what a kill stops, the whole tree. */
  root: number
  /** That root's parent is gone: a terminal or a launcher closed under it. */
  orphan: boolean
}

/**
 * Who listens on a port: a process porlocal runs (its id), a local daemon of the registry, one of Outside porlocal
 * (started by hand), any other app.
 */
export type PortHolder =
  | { kind: 'porlocal'; id: string; name: string; pid: number }
  | { kind: 'daemon'; name: string; pid: number }
  | { kind: 'zombie'; pid: number; name: string; cmd: string; checkout: string }
  | { kind: 'other'; pid: number; name: string; cmd: string }

/**
 * ok: its service on it under porlocal; free: nothing on it; moved: the declared port was taken, the service got
 * `movedTo`; hand: a dev process of a checkout, outside porlocal; conflict: another service or app holds it.
 */
export type PortStatus = 'ok' | 'free' | 'moved' | 'hand' | 'conflict'

/** A port of the projects porlocal knows: leased or declared, run by it, or held by one of their dev processes. */
export interface ProjectPort {
  port: number
  status: PortStatus
  /** The service that has this port (leased, or declared before it moved). */
  expected?: { workspace: string; service: string }
  movedTo?: number
  holder: PortHolder | null
}

/**
 * ok: the target listens and `.env.local` holds its port; down: nothing listens on it; stale: `.env.local` holds
 * another value (or none); unresolved: no port known for the target (not declared, never leased).
 */
export type LinkStatus = 'ok' | 'down' | 'stale' | 'unresolved'

/** An env key of a checkout pointing at a service of another (or the same) checkout: `{url:server/api}`. */
export interface CheckoutLink {
  key: string
  workspace: string
  service: string
  port: number | null
  status: LinkStatus
  /** The value in `.env.local` and the one it should hold, when they differ. */
  written?: string | null
  expected?: string
  /** The target's local host name, if it is an HTTP service. */
  host?: string
}

/** A service of `package.json` `localDev.services` with a `run` command: what porlocal can start there. */
export interface DeclaredService {
  service: string
  run: string
}

/** A checkout porlocal knows (it runs, leases or sees something there, it uses or is used by one of those). */
export interface Checkout {
  path: string
  repo: string
  /** 1 = the main checkout, n = slot n, null = a checkout outside the slot layout. */
  slot: number | null
  /** A slot on no branch (git-slot freed it): no ticket; a project's free slots form one group. */
  free: boolean
  /** A slot whose repo runs git-slot: it can be freed or merged from the dashboard. */
  slotActions: boolean
  label: string
  /** `origin` as `lxtzfr/website` and its web page; null without one (or a host not served over https). */
  remote: { slug: string; url: string } | null
  branch: string | null
  issueUrl: string | null
  declared: DeclaredService[]
  /** Its HTTP services' local host names (`web-2.veezbot.localhost`), by service. */
  hosts: Record<string, string>
  uses: CheckoutLink[]
  usedBy: { workspace: string; label: string; key: string; service: string; status: LinkStatus }[]
}

/** Checkouts linked together: a project's main checkouts, the slots of one ticket. */
export interface ProjectGroup {
  id: string
  /**
   * workspace: an umbrella project, its repos are sub-folders of a workspace repo (my-stack's `git-slot new --repos`);
   * solo: one repo on its own; linked: repos linked together without a workspace repo.
   */
  kind: 'workspace' | 'solo' | 'linked'
  /** The workspace repo, for an umbrella project. */
  workspace: string | null
  /** `TRA-SIM` (a workspace: its `*.code-workspace`, package name or folder), `website` (solo), `porlocal + my-stack`. */
  name: string
  /** `TRA-SIM`, `TRA-SIM · slot 2`, `TRA-SIM · main + slot 2` (a slot using a main checkout),
   * `TRA-SIM · free slots`. */
  label: string
  /**
   * The project it is part of, when bigger than the group: an org with a workspace repo (`veezbot/workspace`) is one
   * project, named by that repo's `*.code-workspace` (`VeezBot`), else by the org; all its repos are in it.
   */
  project: string | null
  /** When all its checkouts are on the same one. */
  branch: string | null
  issueUrl: string | null
  paths: string[]
}

/**
 * A local daemon's health: `busy` took the connection but did not answer in time (blocked, alive), `down` refused it or
 * its port answers another process, `stale` (this one only) runs an older build than its code on disk.
 */
export type DaemonState = 'running' | 'busy' | 'down' | 'stale'

/** A local daemon announced in `<porlocal home>/daemons/` (this one too), alive. */
export interface DaemonInfo {
  name: string
  port: number
  pid: number
  url: string
  version: string
  /** null until its first health probe answered. */
  state: DaemonState | null
  /** Its URL opens a page (brain's viewer), not only an API. */
  page: boolean
  /** porlocal's own daemon, the one serving this dashboard. */
  self: boolean
}

/** What the daemon reads of the machine (one process table + port scan): `/api/events` `machine`. */
export interface MachineResponse {
  zombies: Zombie[]
  ports: ProjectPort[]
  checkouts: Checkout[]
  groups: ProjectGroup[]
  daemons: DaemonInfo[]
}

/**
 * The local host names: the proxy serving them, the hosts helper making them resolve outside browsers (Windows), and
 * whether `.env.local` uses them (`active`: both in place).
 */
export interface LocalNamesStatus {
  active: boolean
  proxy: { port: number; listening: boolean; error?: string }
  /** installed: for this porlocal home; other: for another one; missing: `porlocal hosts install`; unsupported: no helper on this OS. */
  hosts: { helper: 'installed' | 'missing' | 'other' | 'unsupported'; inSync: boolean; error?: string }
  /** The dashboard's own name while the proxy serves it. */
  dashboard: string | null
}

export interface StateResponse {
  processes: (Managed & { ownerAlive: boolean | null })[]
  names: LocalNamesStatus
  leases: Lease[]
  bindings: (Binding & { hostPort: number | undefined })[]
  devices: string[]
  adb: boolean
}

export interface LogsResponse {
  id: string
  text: string
}
