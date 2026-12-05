// The local host names, end to end: which name routes to which service (the known checkouts' HTTP services, named
// by git-slot), the proxy serving them, the hosts helper keeping the hosts file's block in step, and the switch of
// `.env.local` to the names once both are in place (back to ports when either goes).

import type { LocalNamesStatus } from '../api.js'
import { cachedHostOf, DAEMON_HOST, targetOf, withProxyPort, type HostOf } from '../hostNames.js'
import { helperState, readBlockNames, requestNames, type HelperState } from '../hosts/helper.js'
import type { Logger } from '../log.js'
import { daemon } from '../daemonConfig.js'
import { PROXY_PORT } from '../paths.js'
import { serviceUrl } from '../urls.js'
import type { Workspace } from '../workspace.js'
import { Proxy, type ProxyRoutes, type Route } from './proxy.js'
import type { Supervisor } from './supervisor.js'

const HELPER_CHECK_MS = 60_000
const HOSTS_RETRY_MS = 5 * 60_000
const HOSTS_SETTLE_MS = 5_000
const HELPER_LOG = 'C:\\Program Files\\porlocal\\hosts-helper.log'

interface Named {
  workspace: string
  service: string
  label: string
}

export class LocalNames implements ProxyRoutes {
  private readonly hostOf = cachedHostOf()
  private byHost = new Map<string, Named>()
  private paths: string[] = []
  private helper: HelperState = 'missing'
  private hostsError: string | undefined
  private inSync = false
  private requested = ''
  private requestedAt = 0
  private active = false
  private timer: NodeJS.Timeout | undefined
  readonly proxy: Proxy
  /** Called whenever the status changes (the daemon pushes it). */
  onChange: () => void = () => {}

  constructor(
    private readonly sup: Supervisor,
    private readonly log: Logger,
    private readonly helperCheck: () => HelperState = helperState,
  ) {
    this.proxy = new Proxy(PROXY_PORT, this, log, () => this.refresh())
  }

  start(): void {
    this.checkHelper()
    void this.proxy.start()
    this.timer = setInterval(() => this.checkHelper(), HELPER_CHECK_MS)
    this.timer.unref()
  }

  close(): void {
    clearInterval(this.timer)
    this.proxy.close()
  }

  /** Right away rather than at the next check: after `porlocal hosts install`, or a freed port 80. */
  recheck(): LocalNamesStatus {
    this.checkHelper()
    if (!this.proxy.status.listening) void this.proxy.start()
    return this.status()
  }

  /** The known checkouts (each machine snapshot): their HTTP services' names, and the hosts block to match. */
  update(checkouts: Workspace[]): void {
    const next = new Map<string, Named>()
    for (const ws of checkouts) {
      for (const service of Object.keys(ws.services)) {
        const host = this.nameOf(ws, service)
        if (host && !next.has(host)) next.set(host, { workspace: ws.path, service, label: `${ws.name}/${service}` })
      }
    }
    const changed = [...next.keys()].sort().join() !== [...this.byHost.keys()].sort().join()
    this.byHost = next
    const before = new Set(this.paths)
    this.paths = checkouts.map((ws) => ws.path)
    if (changed) this.log.info(`names: ${next.size} service name(s) known`)
    // A checkout seen for the first time (or the first snapshot after the switch) gets the names too.
    const fresh = this.paths.filter((p) => !before.has(p))
    if (this.active && fresh.length) this.sup.setHostOf(this.envHostOf, fresh)
    void this.syncHosts()
  }

  lookup(host: string): Route | undefined {
    if (host === DAEMON_HOST) return { host, label: 'porlocal dashboard', port: daemon.port(), upstreamHost: `127.0.0.1:${daemon.port()}` }
    const named = this.byHost.get(host)
    if (!named) return undefined
    return { host, label: named.label, port: this.sup.runningPort(named.workspace, named.service), hint: `Start it from the dashboard, or \`porlocal run ${named.service}\` in ${named.workspace}.` }
  }

  all(): Route[] {
    return [DAEMON_HOST, ...this.byHost.keys()].map((host) => this.lookup(host)!)
  }

  /** A service's name (git-slot's), if it is declared with a port and not `"http": false`. */
  readonly nameOf = (ws: Workspace, service: string): string | undefined => {
    const decl = ws.services[service]
    return decl?.port && decl.http !== false ? this.hostOf(targetOf(ws, service)) : undefined
  }

  hostFor(workspace: string, service: string): string | undefined {
    for (const [host, n] of this.byHost) if (n.workspace === workspace && n.service === service) return host
    return undefined
  }

  urlOf(workspace: string, service: string, port: number): string {
    return serviceUrl(this.status(), this.hostFor(workspace, service), port)
  }

  /** What `.env.local` renders `{url:...}` with: names only once every client resolves them (proxy + hosts file). */
  readonly envHostOf: HostOf = (target) => {
    const host = this.hostOf(target)
    return host && withProxyPort(host, PROXY_PORT)
  }

  get envActive(): boolean {
    return this.active
  }

  status(): LocalNamesStatus {
    return {
      active: this.active,
      proxy: { ...this.proxy.status },
      hosts: { helper: this.helper, inSync: this.inSync, ...(this.hostsError ? { error: this.hostsError } : {}) },
      dashboard: this.proxy.status.listening ? `http://${withProxyPort(DAEMON_HOST, PROXY_PORT)}` : null,
    }
  }

  private checkHelper(): void {
    const state = this.helperCheck()
    if (state === this.helper) return
    this.log.info(`names: hosts helper ${state}`)
    this.helper = state
    this.requested = ''
    this.refresh()
    void this.syncHosts()
  }

  private refresh(): void {
    const active = this.proxy.status.listening && this.helper === 'installed'
    if (active !== this.active) {
      this.active = active
      this.log.info(`names: .env.local URLs now ${active ? 'use the host names' : 'use ports'} (proxy ${this.proxy.status.listening ? 'listening' : 'down'}, hosts helper ${this.helper})`)
      this.sup.setHostOf(active ? this.envHostOf : undefined, this.paths)
    }
    this.onChange()
  }

  private desired(): string[] {
    return [DAEMON_HOST, ...this.byHost.keys()].sort()
  }

  // The helper runs as SYSTEM through a task: asked when the names change, checked by reading the file back.
  private async syncHosts(): Promise<void> {
    if (this.helper !== 'installed') return this.setSync(false, undefined)
    const desired = this.desired()
    const key = desired.join('\n')
    if (readBlockNames().join('\n') === key) return this.setSync(true, undefined)
    if (key === this.requested && Date.now() - this.requestedAt < HOSTS_RETRY_MS) return
    this.requested = key
    this.requestedAt = Date.now()
    this.log.info(`names: asking the hosts helper for ${desired.length} name(s)`)
    try {
      await requestNames(desired)
    } catch (err) {
      this.log.warn(`names: the hosts helper did not run: ${(err as Error).message}`)
      return this.setSync(false, `the hosts helper did not run: ${(err as Error).message}`)
    }
    await new Promise((r) => setTimeout(r, HOSTS_SETTLE_MS))
    if (readBlockNames().join('\n') === key) {
      this.log.info('names: hosts file block up to date')
      return this.setSync(true, undefined)
    }
    this.log.warn(`names: the hosts helper ran but the block is not up to date (see ${HELPER_LOG})`)
    this.setSync(false, `the hosts helper ran but the hosts file block is not up to date (see ${HELPER_LOG})`)
  }

  private setSync(inSync: boolean, error: string | undefined): void {
    if (inSync === this.inSync && error === this.hostsError) return
    this.inSync = inSync
    this.hostsError = error
    this.onChange()
  }
}
