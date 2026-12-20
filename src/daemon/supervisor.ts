import { spawn, type ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, renameSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { registerProject } from '@lxtzfr/git-slot'
import { dependsOn, expandCommand, injectedEnv, readBlock, resolveEnv, writeBlock, type PortOf } from '../envLocal.js'
import type { HostOf } from '../hostNames.js'
import type { Logger } from '../log.js'
import { DYNAMIC_RANGE, LOGS_DIR } from '../paths.js'
import { isFree, listeningPorts, portHolder, waitListening } from '../ports.js'
import { ancestry, detectOwner, isAlive, killTree, processTable } from '../procs.js'
import { preferredPort, processId, refTarget, resolveWorkspace, shortLabels, siblingCheckouts, workspaceLabel, type Workspace } from '../workspace.js'
import type { Lease, Managed, State, Zombie } from '../api.js'
import { devTreeRoot, leftOverOf, reclaimableOf } from './zombies.js'
import { loadState, saveState } from './state.js'

export interface RunRequest {
  cwd: string
  service: string
  cmd?: string
  /** The CLI's PID: the owner is detected from its ancestors. */
  callerPid: number
  /** Windows PID -> parent's, from MSYS (`readMsysParents`): mends the chain a Git Bash exec cuts. */
  parentHints?: Array<[number, number]>
  /** Explicit owner PID, or null for none (runs until stopped). */
  ownerPid?: number | null
  env: Record<string, string>
  /** A taken port is an error instead of a move. */
  keepPort?: boolean
  graceSec?: number
}

export class UserError extends Error {}

const DEFAULT_GRACE_MS = 30_000
const READY_TIMEOUT_MS = 90_000
// A service declaring no port (a library watcher) listens on nothing: ready once it ran this long without exiting.
const PORTLESS_SETTLE_MS = 2_000
const LOG_ROTATE_BYTES = 10 * 1024 * 1024
/** The processes through which Docker publishes a container's port (Docker Desktop, WSL, Linux). */
const DOCKER = /^(com\.docker\.backend|com\.docker\.vpnkit|vpnkit|wslrelay|docker-proxy|dockerd|rootlesskit)(\.exe)?$/i

export class Supervisor {
  readonly state: State = loadState()
  private readonly children = new Map<string, ChildProcess>()
  private readonly requests = new Map<string, RunRequest>()
  private readonly stopping = new Map<string, Promise<void>>()
  onPortChange: (workspace: string, service: string, port: number) => void = () => {}
  /** The dev processes of known checkouts porlocal did not launch (set by the daemon, which scans the machine). */
  zombies: () => Zombie[] = () => []
  /** Set while porlocal serves the host names (`LocalNames`): `{url:...}` then render `http://<host>`. */
  private hostOf: HostOf | undefined

  constructor(private readonly log: Logger) {
    this.migrateIds()
    for (const p of this.state.processes) {
      if (p.status !== 'starting' && p.status !== 'ready') continue
      if (this.readopt(p)) this.log.info(`${p.name}: re-adopted PID ${p.pid} after a daemon restart`)
      else {
        p.status = 'exited'
        p.exitCode = null
      }
    }
    this.releaseGone()
    this.save()
    setInterval(() => this.watch(), 2000).unref()
  }

  // The recorded PID can be a wrapper (`cmd /c`, pnpm) gone while the server lives on: fall back to the port holder.
  // A watcher restarts its server (PID gone, port free for a moment): the tree's root alive means it is still ours.
  private readopt(p: Managed): boolean {
    p.adopted = true
    // The port holder of a detached service is Docker's own process: never tracked, killing it would take Docker down.
    if (p.stopCmd) return portHolder(p.port) !== null
    const table = processTable()
    const track = (pid: number) => {
      const proc = table.get(pid)
      if (proc) p.root = devTreeRoot(table, proc).pid
    }
    if (isAlive(p.pid)) {
      if (!p.root) track(p.pid)
      return true
    }
    const holder = portHolder(p.port)
    if (holder) {
      p.pid = holder.pid
      track(holder.pid)
      return true
    }
    return p.root !== undefined && isAlive(p.root)
  }

  // Ids were `<folder>/<service>`: two repos of the same folder name shared one (the later run replaced the other's
  // record). Now the checkout's path: a record keeps its log file, the last one of a shared id wins.
  private migrateIds(): void {
    const byId = new Map<string, Managed>()
    for (const p of this.state.processes) byId.set(processId(p.workspace, p.service), { ...p, id: processId(p.workspace, p.service) })
    this.state.processes = [...byId.values()]
    this.relabel()
  }

  /** Each process named by its checkout's shortest unique path tail, among every checkout porlocal knows. */
  private relabel(extra: string[] = []): Map<string, string> {
    const labels = shortLabels([...this.state.processes.map((p) => p.workspace), ...this.state.leases.map((l) => l.workspace), ...extra])
    for (const p of this.state.processes) {
      p.label = labels.get(p.workspace) ?? p.label
      p.name = `${p.label}/${p.service}`
    }
    return labels
  }

  save(): void {
    this.relabel()
    saveState(this.state)
  }

  private nameOf(path: string, service: string): string {
    return `${this.relabel([path]).get(path)}/${service}`
  }

  readonly portOf: PortOf = (workspace, service) => {
    const lease = this.leaseOf(workspace, service)
    if (lease) return lease.port
    return existsSync(workspace) ? preferredPort(resolveWorkspace(workspace), service) : undefined
  }

  leaseOf(workspace: string, service: string): Lease | undefined {
    return this.state.leases.find((l) => l.workspace === workspace && l.service === service)
  }

  /**
   * A process by its id, or by what people type: its name (`veezbot/workspace/db`) or any tail of its path and service
   * (`TRASIM/workspace/db`). Several match: an error naming them.
   */
  find(target: string): Managed | undefined {
    const exact = this.state.processes.find((p) => p.id === target)
    if (exact) return exact
    const t = target.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase()
    const named = this.state.processes.filter((p) => p.name?.toLowerCase() === t)
    const matches = named.length ? named : this.state.processes.filter((p) => `/${p.workspace}/${p.service}`.toLowerCase().endsWith(`/${t}`))
    if (matches.length > 1) throw new UserError(`${target} is ambiguous: ${matches.map((p) => p.name).join(', ')}`)
    return matches[0]
  }

  /** What a `<host>` is served from: only a process porlocal runs, never one started by hand on its port. */
  runningPort(workspace: string, service: string): number | undefined {
    return this.running(workspace, service)?.port
  }

  private running(workspace: string, service: string): Managed | undefined {
    return this.state.processes.find((p) => p.workspace === workspace && p.service === service && (p.status === 'starting' || p.status === 'ready'))
  }

  // Names the holder; flags the same checkout started by hand (`pnpm dev` in a terminal): porlocal never points other
  // repos at a process it did not launch, so that one is to stop. Not when the path is a repo nested in it (workspace).
  private describeHolder(port: number, ws: Workspace): string {
    const holder = portHolder(port)
    if (!holder) return 'another process'
    const table = processTable()
    const info = table.get(holder.pid)
    const root = `${ws.path.toLowerCase()}/`
    let current = info
    for (let depth = 0; current && depth < 5; depth++, current = table.get(current.ppid)) {
      const cmd = current.cmd.replace(/\\/g, '/').toLowerCase()
      const at = cmd.indexOf(root)
      if (at < 0) continue
      const next = cmd.slice(at + root.length).split(/[/"\s]/)[0]
      if (next && existsSync(join(ws.path, next, '.git'))) break
      return `PID ${holder.pid} (${info?.name ?? '?'}, this checkout started outside porlocal: stop it)`
    }
    return `PID ${holder.pid}${info ? ` (${info.name})` : ''}`
  }

  /**
   * Only Docker listens on the port (its backend, WSL's relay): a container publishes it. A detached service's own
   * container, still up from before porlocal ran it, is not a reason to move it: its idempotent `up` takes it back
   * (a foreign container makes that `up` fail, which says so).
   */
  private heldByDocker(port: number): boolean {
    const pids = [...listeningPorts()].filter(([, ports]) => ports.includes(port)).map(([pid]) => pid)
    if (!pids.length) return false
    const table = processTable()
    return pids.every((pid) => DOCKER.test(table.get(pid)?.name ?? ''))
  }

  private async pickDynamic(): Promise<number> {
    const leased = new Set(this.state.leases.map((l) => l.port))
    for (let port = DYNAMIC_RANGE.from; port <= DYNAMIC_RANGE.to; port++) {
      if (!leased.has(port) && (await isFree(port))) return port
    }
    throw new UserError(`no free port in ${DYNAMIC_RANGE.from}-${DYNAMIC_RANGE.to}`)
  }

  /**
   * The workspace + service's port: its declared one (`git-slot`'s) whenever free, else the one it holds, else a dynamic
   * one. Never silent: `blocked` says why it is not on its declared port; the caller rewrites what reads it.
   */
  async lease(ws: Workspace, service: string, newPort = false): Promise<{ port: number; moved: boolean; blocked?: string }> {
    registerProject(ws.main)
    const preferred = preferredPort(ws, service)
    const existing = this.leaseOf(ws.path, service)
    const running = this.running(ws.path, service)
    if (running) return { port: running.port, moved: false }
    const leasedToOther = (port: number) => this.state.leases.find((l) => l.port === port && !(l.workspace === ws.path && l.service === service))
    const detached = !!ws.services[service]?.stop
    let blocked: string | undefined
    for (const port of new Set([preferred, existing?.port].filter((p): p is number => p !== undefined))) {
      const other = leasedToOther(port)
      if (!other && ((await isFree(port)) || (detached && this.heldByDocker(port)))) return this.setLease(ws, service, port, port === preferred ? undefined : blocked)
      blocked ??= `port ${port} is ${other ? `leased to ${other.workspace} (${other.service})` : `taken by ${this.describeHolder(port, ws)}`}`
    }
    if (blocked && !newPort) throw new UserError(`${blocked}: free it (or take another port: run without --keep-port, lease --new-port)`)
    return this.setLease(ws, service, await this.pickDynamic(), blocked)
  }

  private setLease(ws: Workspace, service: string, port: number, blocked?: string): { port: number; moved: boolean; blocked?: string } {
    const existing = this.leaseOf(ws.path, service)
    const previous = existing?.port ?? preferredPort(ws, service)
    if (existing) existing.port = port
    else this.state.leases.push({ workspace: ws.path, service, port, preferred: preferredPort(ws, service) })
    this.save()
    const moved = previous !== undefined && previous !== port
    if (moved || !existing) this.log.info(`lease ${workspaceLabel(ws)}/${service} -> ${port}${blocked ? ` (${blocked})` : ''}`)
    return { port, moved, blocked }
  }

  release(workspace: string, service: string): Lease | undefined {
    if (this.running(workspace, service)) throw new UserError(`${service} is running: stop it first`)
    const lease = this.leaseOf(workspace, service)
    this.state.leases = this.state.leases.filter((l) => l !== lease)
    this.save()
    if (lease) this.log.info(`released ${workspace}/${service} (${lease.port})`)
    return lease
  }

  /** The leases of checkouts whose folder is gone (a removed worktree), never one with a process running: released. */
  releaseGone(): Lease[] {
    const gone = this.state.leases.filter((l) => !existsSync(l.workspace) && !this.running(l.workspace, l.service))
    for (const l of gone) this.release(l.workspace, l.service)
    // The stopped runs of a removed checkout too: `status` would list a folder that no longer exists.
    const kept = this.state.processes.filter((p) => existsSync(p.workspace) || p.status === 'starting' || p.status === 'ready')
    if (kept.length !== this.state.processes.length) this.state.processes = kept
    return gone
  }

  /** Rewrites `.env.local` of `ws`; returns the values (also injected into the process). */
  writeEnv(ws: Workspace): Record<string, string> {
    if (Object.keys(ws.env).length === 0) return {}
    const { values, skipped } = resolveEnv(ws, this.portOf, this.hostOf)
    if (writeBlock(ws.path, values)) this.log.info(`${workspaceLabel(ws)}: .env.local rewritten (${Object.entries(values).filter(([k]) => !/DATABASE/i.test(k)).map(([k, v]) => `${k}=${v}`).join(', ')})`)
    for (const reason of skipped) this.log.warn(`${workspaceLabel(ws)}: .env.local kept ${reason}`)
    return values
  }

  /**
   * Host names served or not any more: rewrite the `.env.local` block of every checkout in `paths` that has one and
   * restart what porlocal runs where it changed (its env was injected at start), as a port move does.
   */
  setHostOf(hostOf: HostOf | undefined, paths: string[]): void {
    this.hostOf = hostOf
    for (const path of paths) {
      if (!existsSync(path)) continue
      const ws = resolveWorkspace(path)
      const block = readBlock(ws.path)
      // Never a `.env.local` created unasked: a checkout without its block has nothing pointing anywhere yet.
      if (Object.keys(block).length === 0) continue
      const before = JSON.stringify(block)
      this.writeEnv(ws)
      if (JSON.stringify(readBlock(ws.path)) === before) continue
      for (const p of this.state.processes.filter((x) => x.workspace === ws.path && !x.stopCmd && (x.status === 'starting' || x.status === 'ready'))) {
        this.log.info(`${p.name}: restarting, its URLs now ${hostOf ? 'use host names' : 'use ports'}`)
        void this.restart(p.id).catch((err) => this.log.error(`${p.name}: restart failed`, err))
      }
    }
  }

  /** A port moved: rewrite the `.env.local` of every checkout reading it and restart what porlocal runs there. */
  private propagate(ws: Workspace, service: string, port: number): string[] {
    const notes: string[] = []
    for (const path of siblingCheckouts(ws)) {
      if (path === ws.path) continue
      const other = resolveWorkspace(path)
      if (!dependsOn(other, ws.path, service)) continue
      this.writeEnv(other)
      // Never a detached service: a database would bounce for a port it doesn't read.
      const running = this.state.processes.filter((p) => p.workspace === other.path && !p.stopCmd && (p.status === 'starting' || p.status === 'ready'))
      for (const p of running) {
        this.log.info(`${p.name}: restarting, ${workspaceLabel(ws)}/${service} moved to ${port}`)
        void this.restart(p.id).catch((err) => this.log.error(`${p.name}: restart failed`, err))
      }
      notes.push(`${workspaceLabel(other)}: .env.local now points at ${port}${running.length ? `, restarting ${running.map((p) => p.service).join(', ')}` : ''}`)
    }
    this.save()
    this.onPortChange(ws.path, service, port)
    return notes
  }

  // The process writes straight into its log file (no pipe through the daemon): it keeps running and logging when the
  // daemon stops, where a pipe would break (EPIPE) with it. Rotated at each start.
  private openLog(file: string, header: string): number {
    mkdirSync(LOGS_DIR, { recursive: true })
    if (existsSync(file) && statSync(file).size > LOG_ROTATE_BYTES) renameSync(file, `${file}.1`)
    appendFileSync(file, header)
    return openSync(file, 'a')
  }

  /** Starts what `service` needs and is not up, with the same owner; returns a note per service started. */
  private async startNeeds(ws: Workspace, req: RunRequest, chain: string[]): Promise<string[]> {
    const id = processId(ws.path, req.service)
    const name = this.nameOf(ws.path, req.service)
    const notes: string[] = []
    for (const ref of ws.services[req.service]?.needs ?? []) {
      const target = refTarget(ws, ref)
      if (this.running(target.workspace, target.service)?.status === 'ready') continue
      const dep = await this.run({ ...req, cwd: target.workspace, service: target.service, cmd: undefined }, [...chain, id])
      if (dep.status !== 'ready') throw new UserError(`${name} needs ${dep.name}, which is not ready (porlocal logs ${dep.name})`)
      this.log.info(`${name}: needs ${dep.name}, up on ${dep.port}`)
      notes.push(...(dep.notes ?? []), `needs ${dep.name}: up on ${dep.port}`)
    }
    return notes
  }

  async run(req: RunRequest, chain: string[] = []): Promise<Managed> {
    const ws = resolveWorkspace(req.cwd)
    registerProject(ws.main)
    const id = processId(ws.path, req.service)
    const name = this.nameOf(ws.path, req.service)
    const label = name.slice(0, -(req.service.length + 1))
    if (chain.includes(id)) throw new UserError(`needs cycle: ${[...chain, id].map((x) => x.split('/').pop()).join(' -> ')}`)
    const cmd = req.cmd ?? ws.services[req.service]?.run
    if (!cmd) throw new UserError(`${label} declares no "${req.service}" with a run command (localDev.services): pass it after --`)
    const needed = await this.startNeeds(ws, req, chain)
    // `up` twice is fine: what runs stays as is.
    const current = this.running(ws.path, req.service)
    if (current) return { ...current, notes: [...needed, 'already running'] }

    // Free port or not: a left-over watcher of this checkout rebuilds and takes it back at its next file change.
    const stop = req.cmd ? undefined : ws.services[req.service]?.stop
    const portless = !req.cmd && ws.services[req.service] !== undefined && !ws.services[req.service]?.port
    let leftOver = stop ? [] : leftOverOf(this.zombies(), ws.path, cmd)
    const before = this.find(id)
    if (before && leftOver.length) {
      // Porlocal's own lost run (its watcher restarted it out of the tree porlocal stopped): stopped, not asked about.
      const ports = [before.port, this.leaseOf(ws.path, req.service)?.port, preferredPort(ws, req.service)].filter((p): p is number => p !== undefined)
      const mine = reclaimableOf(leftOver, cmd, ports)
      for (const root of new Set(mine.map((z) => z.root))) {
        if (!isAlive(root)) continue
        killTree(root)
        this.log.warn(`${name}: stopped PID ${root}, porlocal's own earlier run left orphan`)
      }
      const freed = mine.flatMap((z) => z.ports)
      const until = Date.now() + 10_000
      for (const port of freed) while (Date.now() < until && !(await isFree(port))) await new Promise((r) => setTimeout(r, 300))
      leftOver = leftOver.filter((z) => !mine.includes(z))
    }
    if (leftOver.length) {
      const names = leftOver.map((z) => `PID ${z.root} (${z.name}${z.ports.length ? `, port ${z.ports.join(' ')}` : ', not listening'}${z.orphan ? ', orphan' : ''})`).join('; ')
      const lost = this.find(id)?.adopted ? ' porlocal ran it before and lost track of it (a daemon restart, a watcher restart).' : ''
      const kill = [...new Set(leftOver.map((z) => z.root))].map((root) => `porlocal kill ${root}`).join(' && ')
      throw new UserError(`${name}: already there outside porlocal: ${names}.${lost} Stop it with \`${kill}\` (its whole tree), then run again. If you did not start it yourself, ask the user first: it may be their own terminal's server`)
    }

    const { port, moved, blocked } = await this.lease(ws, req.service, !req.keepPort)
    const values = this.writeEnv(ws)
    const notes = [
      ...needed,
      ...(blocked ? [`${blocked}: on ${port} instead`] : moved ? [`back on its declared port ${port}`] : []),
      ...(moved ? this.propagate(ws, req.service, port) : []),
    ]

    let owner: Managed['owner'] = null
    if (req.ownerPid === undefined) {
      const found = detectOwner(processTable(), req.callerPid, new Map(req.parentHints ?? []))
      owner = found ? { pid: found.pid, name: found.name } : null
    } else if (req.ownerPid !== null) {
      owner = { pid: req.ownerPid, name: processTable().get(req.ownerPid)?.name ?? '?' }
    }

    const expanded = expandCommand(cmd, ws, req.service, port, this.portOf, this.hostOf)
    // Readable, and one per checkout: two clones of a repo never share a log.
    const hash = createHash('sha1').update(ws.path).digest('hex').slice(0, 6)
    const logFile = join(LOGS_DIR, `${workspaceLabel(ws)}_${req.service}-${hash}.log`.replace(/[\\/:@]/g, '_'))
    const env = { ...req.env, ...injectedEnv(ws, values), PORT: String(port) }
    const fd = this.openLog(logFile, `\n--- ${new Date().toISOString()} porlocal: ${expanded} (port ${port})\n`)
    let child: ChildProcess
    try {
      child = spawn(expanded, {
        cwd: ws.path,
        env,
        shell: true,
        windowsHide: true,
        // Its own process group off Windows, so the whole tree can be signalled.
        detached: process.platform !== 'win32',
        stdio: ['ignore', fd, fd],
      })
    } finally {
      closeSync(fd)
    }
    if (!child.pid) throw new UserError(`could not start: ${expanded}`)

    const managed: Managed = {
      id,
      workspace: ws.path,
      label,
      name,
      service: req.service,
      port,
      cmd: expanded,
      ...(stop ? { stopCmd: expandCommand(stop, ws, req.service, port, this.portOf, this.hostOf) } : {}),
      pid: child.pid,
      owner,
      graceMs: (req.graceSec ?? DEFAULT_GRACE_MS / 1000) * 1000,
      status: 'starting',
      startedAt: Date.now(),
      logFile,
      ...(portless ? { portless: true } : {}),
    }
    this.state.processes = [...this.state.processes.filter((p) => p.id !== id), managed]
    this.children.set(id, child)
    this.requests.set(id, req)
    this.log.info(`${name}: started PID ${child.pid} on ${port}, owner ${owner ? `${owner.name} (${owner.pid})` : 'none'}: ${expanded}`)
    this.save()

    const exited = new Promise<number | null>((done) => child.on('exit', done))
    child.on('exit', (code) => {
      // A restart may already have started the next child under the same id.
      if (this.children.get(id) === child) this.children.delete(id)
      // A detached service's command returns once it is started.
      if (managed.status === 'stopped' || (stop && code === 0)) return
      managed.status = 'exited'
      managed.exitCode = code
      this.log.info(`${name}: exited (code ${code})`)
      this.save()
    })

    // Its command first: an image being pulled listens on nothing for longer than the ready timeout.
    if (stop && (await exited) !== 0) return { ...managed, notes }
    if (portless) {
      await Promise.race([exited, new Promise((r) => setTimeout(r, PORTLESS_SETTLE_MS))])
      if (managed.status === 'starting') {
        managed.status = 'ready'
        this.log.info(`${name}: running (no port)`)
        this.save()
      }
      return { ...managed, notes }
    }
    const ready = await waitListening(port, READY_TIMEOUT_MS, () => managed.status === 'starting')
    if (ready && managed.status === 'starting') {
      // Any listener makes the port busy: ready only when it is ours (our tree), else a foreign one took it.
      const holder = stop ? null : portHolder(port)
      if (holder && !ancestry(processTable(), holder.pid).some((a) => a.pid === managed.pid) && holder.pid !== managed.pid) {
        this.stop(id, `port ${port} is held by PID ${holder.pid}, not by this process`)
        this.log.warn(`${name}: ${managed.stopReason}`)
      } else {
        managed.status = 'ready'
        this.log.info(`${name}: listening on ${port}`)
        this.save()
      }
    }
    return { ...managed, notes }
  }

  stop(id: string, reason = 'stopped by request'): Managed {
    const p = this.find(id)
    if (!p) throw new UserError(`unknown process ${id}`)
    if (p.status === 'starting' || p.status === 'ready') {
      p.status = 'stopped'
      p.stopReason = reason
      delete p.ownerLostAt
      if (p.stopCmd) {
        // Its start command may still be running (a pull).
        if (this.children.has(id)) killTree(p.pid)
        this.runStop(p)
      } else killTree(p.root ?? p.pid)
      this.log.info(`${p.name}: stopped ${p.stopCmd ? `with ${p.stopCmd}` : `PID ${p.root ?? p.pid}`} (${reason})`)
      this.save()
    }
    return p
  }

  private runStop(p: Managed): void {
    const fd = this.openLog(p.logFile, `\n--- ${new Date().toISOString()} porlocal: ${p.stopCmd}\n`)
    try {
      const child = spawn(p.stopCmd!, { cwd: p.workspace, env: process.env, shell: true, windowsHide: true, stdio: ['ignore', fd, fd] })
      const done = new Promise<void>((resolve) => {
        child.on('error', (err) => this.log.error(`${p.name}: stop command failed`, err))
        child.on('close', (code) => {
          if (code !== 0) this.log.warn(`${p.name}: stop command exited with code ${code} (porlocal logs ${p.name})`)
          resolve()
        })
      })
      this.stopping.set(p.id, done)
    } finally {
      closeSync(fd)
    }
  }

  async restart(id: string): Promise<Managed> {
    const p = this.find(id)
    if (!p) throw new UserError(`unknown process ${id}`)
    const req = this.requests.get(id) ?? { cwd: p.workspace, service: p.service, callerPid: process.pid, ownerPid: p.owner?.pid ?? null, env: process.env as Record<string, string> }
    // A dead owner (why it was stopped, or a dashboard start long after) would stop the new process again at once.
    const ownerAlive = p.owner !== null && p.owner !== undefined && isAlive(p.owner.pid)
    if (p.owner && !ownerAlive) this.log.info(`${p.name}: owner ${p.owner.name} (${p.owner.pid}) is gone, restarting without owner`)
    this.stop(id, 'restart')
    await this.stopping.get(id)
    const until = Date.now() + 10_000
    while (Date.now() < until && !(await isFree(p.port))) await new Promise((r) => setTimeout(r, 300))
    return this.run({ ...req, ownerPid: ownerAlive ? p.owner!.pid : null })
  }

  forget(id: string): void {
    const p = this.find(id)
    if (p && (p.status === 'starting' || p.status === 'ready')) throw new UserError(`${p.name} is running: stop it first`)
    this.state.processes = this.state.processes.filter((x) => x.id !== id)
    this.save()
  }

  private watch(): void {
    let changed = false
    for (const p of this.state.processes) {
      if (p.status !== 'starting' && p.status !== 'ready') continue
      if (p.adopted && !isAlive(p.pid) && !this.readopt(p)) {
        p.status = 'exited'
        p.exitCode = null
        changed = true
        continue
      }
      if (p.stopCmd && p.status === 'ready') void this.checkDetached(p)
      if (p.adopted && p.status === 'starting') void this.checkStarted(p)
      if (!p.owner) continue
      if (isAlive(p.owner.pid)) {
        if (p.ownerLostAt) {
          delete p.ownerLostAt
          changed = true
        }
        continue
      }
      if (!p.ownerLostAt) {
        p.ownerLostAt = Date.now()
        this.log.warn(`${p.name}: owner ${p.owner.name} (${p.owner.pid}) gone, stopping in ${p.graceMs / 1000}s`)
        changed = true
      } else if (Date.now() - p.ownerLostAt >= p.graceMs) {
        this.stop(p.id, `owner ${p.owner.name} (${p.owner.pid}) gone`)
      }
    }
    this.releaseGone()
    if (changed) this.save()
  }

  // The `run` waiting for its port went with the previous daemon.
  private async checkStarted(p: Managed): Promise<void> {
    if ((!p.portless && (await isFree(p.port))) || p.status !== 'starting') return
    p.status = 'ready'
    this.log.info(`${p.name}: listening on ${p.port}`)
    this.save()
  }

  // No process to watch: a detached service is up while its port is.
  private async checkDetached(p: Managed): Promise<void> {
    if (!(await isFree(p.port)) || p.status !== 'ready') return
    p.status = 'exited'
    p.exitCode = null
    this.log.info(`${p.name}: nothing on ${p.port} any more`)
    this.save()
  }

  /** Keeps a process running whatever happens to its owner (`porlocal keep`). */
  keep(id: string): Managed {
    const p = this.find(id)
    if (!p) throw new UserError(`unknown process ${id}`)
    p.owner = null
    delete p.ownerLostAt
    this.log.info(`${p.name}: no owner any more, runs until stopped`)
    this.save()
    return p
  }
}
