import type { DaemonInfo, DaemonState } from '../api.js'
import type { Logger } from '../log.js'
import type { DaemonEntry } from '../my-stack/daemon/registry.mjs'

interface Probe {
  state: Exclude<DaemonState, 'stale'>
  /** Its `/` answers an HTML page (brain's viewer): checked once per process, while it answers. */
  page: boolean | null
}

export interface LocalDaemonsOptions {
  /** The registry's live entries (`listDaemons()`). */
  list: () => DaemonEntry[]
  /** This daemon's PID: its own entry is never probed (it answers by definition). */
  self: number
  /** This daemon's build changed on disk since it started (a rebuild without the restart). */
  selfStale: () => boolean
  /** A probe result changed: the machine feed pushes the new list. */
  onChange: () => void
  log: Logger
  timeoutMs?: number
  /** Probes at most this often per daemon: the machine is read every 5 s while a dashboard is open. */
  everyMs?: number
}

/**
 * Aborts `ms` after now, counted on a running event loop: this daemon blocks it for seconds while it reads the process
 * table, and a plain timeout would then fire before the answer that came in meanwhile is read (a false `busy`).
 */
export function patientTimeout(ms: number): AbortSignal {
  const controller = new AbortController()
  setTimeout(() => setTimeout(() => controller.abort(new DOMException('timed out', 'TimeoutError')), 100), ms)
  return controller.signal
}

/**
 * The local daemons of the registry, with their state: the list itself is read synchronously (the machine snapshot),
 * the health probes run in the background and their last result is what the next snapshot shows.
 */
export class LocalDaemons {
  private readonly probes = new Map<number, Probe>()
  private readonly probedAt = new Map<number, number>()
  private readonly inFlight = new Set<number>()

  constructor(private readonly o: LocalDaemonsOptions) {}

  list(): DaemonInfo[] {
    const entries = this.o.list()
    const pids = new Set(entries.map((e) => e.pid))
    for (const pid of this.probes.keys()) if (!pids.has(pid)) this.forget(pid)
    return entries
      .map((e): DaemonInfo => {
        const self = e.pid === this.o.self
        if (!self) this.probe(e)
        const probe = this.probes.get(e.pid)
        const state: DaemonState | null = self ? (this.o.selfStale() ? 'stale' : 'running') : probe?.state ?? null
        return { name: e.name, port: e.port, pid: e.pid, url: e.url, version: e.version, state, page: !self && probe?.page === true, self }
      })
      .sort((a, b) => Number(a.self) - Number(b.self) || a.name.localeCompare(b.name))
  }

  private forget(pid: number) {
    this.probes.delete(pid)
    this.probedAt.delete(pid)
  }

  private probe(e: DaemonEntry) {
    if (this.inFlight.has(e.pid) || Date.now() - (this.probedAt.get(e.pid) ?? 0) < (this.o.everyMs ?? 4000)) return
    this.inFlight.add(e.pid)
    this.probedAt.set(e.pid, Date.now())
    void this.read(e)
      .then((next) => {
        const prev = this.probes.get(e.pid)
        this.probes.set(e.pid, next)
        if (prev?.state === next.state && prev.page === next.page) return
        if (prev && prev.state !== next.state) this.o.log.info(`daemon ${e.name} (PID ${e.pid}): ${prev.state} -> ${next.state}`)
        this.o.onChange()
      })
      .catch((err) => this.o.log.error(`daemon ${e.name} probe`, err))
      .finally(() => this.inFlight.delete(e.pid))
  }

  private async read(e: DaemonEntry): Promise<Probe> {
    const timeoutMs = this.o.timeoutMs ?? 2000
    const known = this.probes.get(e.pid)?.page ?? null
    try {
      const res = await fetch(e.health, { signal: patientTimeout(timeoutMs) })
      const body = res.ok ? await res.json().catch(() => null) : null
      // Its port answered by something else (another process took it after a crash): not this daemon.
      if (body?.pid !== e.pid) return { state: 'down', page: known }
    } catch (err) {
      // A timeout is a daemon blocked for a while (a long scan), never a stopped one.
      const kind = (err as Error).name
      return { state: kind === 'TimeoutError' || kind === 'AbortError' ? 'busy' : 'down', page: known }
    }
    return { state: 'running', page: known ?? (await this.servesPage(e.url, timeoutMs)) }
  }

  private async servesPage(url: string, timeoutMs: number): Promise<boolean | null> {
    try {
      const res = await fetch(url, { headers: { accept: 'text/html' }, signal: patientTimeout(timeoutMs) })
      await res.body?.cancel()
      return res.ok && (res.headers.get('content-type') ?? '').startsWith('text/html')
    } catch {
      return null // asked again on the next probe
    }
  }
}
