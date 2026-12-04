import type { StateResponse } from '../api.js'
import type { DaemonTrayView } from '../my-stack/daemon/daemonTray.mjs'
import type { TrayItem, TrayNotice } from '../my-stack/daemon/tray.mjs'

// What porlocal's tray icon shows and adds to the daemon module's base menu (Open porlocal, Open log, Restart, Stop).

/** The dashboard's logo: Tabler's "anchor" outline (24 units, MIT). */
export const ANCHOR = ['M12 9v12m-8 -8a8 8 0 0 0 16 0m1 0h-2m-14 0h-2', 'M9 6a3 3 0 1 0 6 0a3 3 0 1 0 -6 0']
/** idle: all is well; warn: a service exited with an error or lost its owner. */
export const COLORS: Record<'idle' | 'warn', [string, string]> = {
  idle: ['#2da44e', '#1a7f37'],
  warn: ['#d4a72c', '#bf8700'],
}

/** A service's item id: `open:<url>`, only an http URL of this machine (the id comes back from the host process). */
export const serviceUrlOf = (id: string): string | undefined => /^open:(http:\/\/(?:localhost:\d+|[a-z0-9.-]+\.localhost(?::\d+)?))$/.exec(id)?.[1]

/** What the tray shows, and the balloons for what changed. */
export interface PorlocalTray {
  view: DaemonTrayView
  balloons: TrayNotice[]
}

const running = (status: string) => status === 'ready' || status === 'starting'

/** What the tray shows for the daemon's state, and what changed since `prev` worth a balloon. */
export function trayView(state: StateResponse, prev: StateResponse | null): PorlocalTray {
  const live = state.processes.filter((p) => running(p.status)).sort((a, b) => a.name.localeCompare(b.name))
  const failed = state.processes.filter((p) => p.status === 'exited' && typeof p.exitCode === 'number' && p.exitCode !== 0)
  const orphaned = live.filter((p) => p.ownerLostAt)
  const parts = [`${live.length} running`, failed.length && `${failed.length} exited`, orphaned.length && `${orphaned.length} owner gone`].filter(Boolean)

  const balloons: TrayNotice[] = []
  const before = new Map((prev?.processes ?? []).map((p) => [p.id, p]))
  for (const p of state.processes) {
    const was = before.get(p.id)
    if (!was) continue
    if (running(was.status) && p.status === 'exited') balloons.push({ title: `${p.name} exited`, text: `code ${p.exitCode ?? '?'}, port ${p.port}` })
    if (p.ownerLostAt && !was.ownerLostAt && p.owner) {
      balloons.push({ title: `${p.name}: owner gone`, text: `${p.owner.name} (${p.owner.pid}) closed: stops in ${Math.round(p.graceMs / 1000)} s unless kept` })
    }
  }

  const items: TrayItem[] = live.map((p) => {
    const url = p.url ?? `http://localhost:${p.port}`
    const named = !url.startsWith('http://localhost:')
    return { id: `open:${url}`, label: `${p.name}  ${named ? url.slice('http://'.length) : `:${p.port}`}${p.status === 'starting' ? ' (starting)' : ''}` }
  })
  return {
    view: { state: failed.length || orphaned.length ? 'warn' : 'idle', status: parts.join(', '), items: items.length ? ['-', ...items] : [] },
    balloons,
  }
}
