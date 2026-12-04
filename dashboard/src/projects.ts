import { projectView, type GroupView } from '../../src/projectView'
import { useDaemonState, useMachine } from './api'
import { groupCounts } from './health'

/** What the home page shows a card for: an org with a workspace repo (all its repos), or else one group. */
export interface Project {
  slug: string
  name: string
  /** `veezbot/`: what its repos' names start with, left out inside its page. */
  prefix: string | null
  groups: GroupView[]
  running: number
  total: number
  /** When porlocal last started something in it (ms), 0 if never. */
  lastStart: number
}

const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'project'

export function toProjects(groups: GroupView[]): Project[] {
  const byKey = new Map<string, GroupView[]>()
  for (const g of groups) {
    const key = g.group.project ? `project:${g.group.project}` : g.group.id
    byKey.set(key, [...(byKey.get(key) ?? []), g])
  }
  const used = new Set<string>()
  const list = [...byKey.values()].map((gs): Project => {
    const name = gs[0]!.group.project ?? gs[0]!.group.label
    let slug = slugify(name)
    for (let n = 2; used.has(slug); n++) slug = `${slugify(name)}-${n}`
    used.add(slug)
    const owners = new Set(gs.flatMap((g) => g.checkouts.map((v) => v.checkout.remote?.slug.split('/')[0] ?? null)))
    const owner = owners.size === 1 ? [...owners][0] : null
    const counts = gs.map(groupCounts)
    // The groups that run first inside a project page.
    const sorted = [...gs].sort((a, b) => Number(groupCounts(b).running > 0) - Number(groupCounts(a).running > 0))
    return {
      slug,
      name,
      prefix: gs[0]!.group.project && owner ? `${owner}/` : null,
      groups: sorted,
      running: counts.reduce((n, c) => n + c.running, 0),
      total: counts.reduce((n, c) => n + c.total, 0),
      lastStart: Math.max(0, ...gs.flatMap((g) => g.checkouts.flatMap((v) => v.services.map((r) => r.process?.startedAt ?? 0)))),
    }
  })
  // What runs first, then the most recently started, then by name.
  return list.sort((a, b) => Number(b.running > 0) - Number(a.running > 0) || b.lastStart - a.lastStart || a.name.localeCompare(b.name))
}

/** The daemon's pushed state, as projects. */
export function useProjects() {
  const state = useDaemonState()
  const machine = useMachine()
  const groups = state.data ? projectView(state.data, machine.data) : []
  return { state, machine, groups, projects: toProjects(groups) }
}

/** `server + web + workspace` rather than `veezbot/server + veezbot/web + veezbot/workspace` inside VeezBot's page. */
export const strip = (label: string, prefix: string | null) => (prefix ? label.split(prefix).join('') : label)
