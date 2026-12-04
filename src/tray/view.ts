import type { StateResponse } from '../api.js'
import type { TrayItem, TrayNotice, TrayView } from '../my-stack/daemon/tray.mjs'

/** The dashboard's logo: Tabler's "anchor" outline (24 units, MIT). */
export const ANCHOR = ['M12 9v12m-8 -8a8 8 0 0 0 16 0m1 0h-2m-14 0h-2', 'M9 6a3 3 0 1 0 6 0a3 3 0 1 0 -6 0']
/** idle: the daemon runs, all is well; warn: a service exited with an error or lost its owner; off: daemon down. */
export const COLORS: Record<'idle' | 'warn' | 'off', [string, string]> = {
  idle: ['#2da44e', '#1a7f37'],
  warn: ['#d4a72c', '#bf8700'],
  off: ['#8c959f', '#6e7781'],
}

/** What the tray shows, and the balloons for what changed. */
export interface PorlocalTray {
  view: TrayView
  balloons: TrayNotice[]
}

const SEP = '-' as const
const running = (status: string) => status === 'ready' || status === 'starting'

/** What the tray shows for the daemon's state (null: unreachable), and what changed since `prev` worth a balloon. */
export function trayView(state: StateResponse | null, prev: StateResponse | null): PorlocalTray {
  if (!state) {
    return {
      view: {
        state: 'off',
        tooltip: 'porlocal: daemon not running',
        items: [{ id: 'daemon:start', label: 'Start daemon', bold: true }, SEP, { id: 'quit', label: 'Quit tray' }],
        defaultId: 'daemon:start',
      },
      balloons: [],
    }
  }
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

  const services: TrayItem[] = live.map((p) => {
    const url = p.url ?? `http://localhost:${p.port}`
    const named = !url.startsWith('http://localhost:')
    return { id: `open:${url}`, label: `${p.name}  ${named ? url.slice('http://'.length) : `:${p.port}`}${p.status === 'starting' ? ' (starting)' : ''}` }
  })
  return {
    view: {
      state: failed.length || orphaned.length ? 'warn' : 'idle',
      // The module cuts it to what Windows accepts.
      tooltip: `porlocal: ${parts.join(', ')}`,
      items: [
        { id: 'dashboard', label: 'Open dashboard', bold: true },
        ...(services.length ? [SEP, ...services] : []),
        SEP,
        { id: 'daemon:restart', label: 'Restart daemon' },
        { id: 'daemon:stop', label: 'Stop daemon' },
        SEP,
        { id: 'quit', label: 'Quit tray' },
      ],
      defaultId: 'dashboard',
    },
    balloons,
  }
}
