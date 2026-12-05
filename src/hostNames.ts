// Local host names (`web-2.veezbot.localhost`): git-slot names them (`serviceHost`), porlocal serves them (its proxy) and
// makes non-browser clients resolve them (the hosts file). Never named here.

import { serviceHost, type HostOf, type Target } from '@lxtzfr/git-slot'
import type { Workspace } from './workspace.js'

export type { HostOf }
export { withProxyPort } from './urls.js'

/** The dashboard's own name: one label before `localhost`, so it can never be a git-slot name (2+ labels). */
export const DAEMON_HOST = 'porlocal.localhost'

export const targetOf = (ws: Workspace, service: string): Target => ({ path: ws.path, main: ws.main, repo: ws.repo, n: ws.n, service })

/**
 * `serviceHost` memoised (it spawns git for the org), a throw (no declared port) giving no name: such a service
 * keeps its `localhost:<port>` URL instead of losing its key.
 */
export function cachedHostOf(ttlMs = 5 * 60_000): HostOf {
  const cache = new Map<string, { host: string | undefined; at: number }>()
  return (target) => {
    const key = `${target.path}|${target.service}`
    const hit = cache.get(key)
    if (hit && Date.now() - hit.at < ttlMs) return hit.host
    let host: string | undefined
    try {
      host = serviceHost(target)
    } catch {
      host = undefined
    }
    cache.set(key, { host, at: Date.now() })
    return host
  }
}
