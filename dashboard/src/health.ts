import type { GroupView } from '../../src/projectView'
import { isRunning } from './format'
import type { Target } from './highlight'

/** Something that needs a look, and the row it is about (clicking it scrolls there). */
export interface Issue {
  key: string
  text: string
  /** The group (and checkout, in a group of several) it is in. */
  where: string
  target: Target
}

export function groupIssues(g: GroupView): Issue[] {
  const issues: Issue[] = []
  for (const { checkout: c, services, hand } of g.checkouts) {
    const where = c.remote?.slug ?? c.label
    const add = (text: string, service?: string) => issues.push({ key: `${c.path}|${service ?? ''}|${text}`, text, where, target: { workspace: c.path, service } })
    for (const l of c.uses.filter((x) => x.status === 'stale')) add(`.env.local ${l.key} is stale: rewrite it`)
    for (const r of services) {
      if (r.portState?.status === 'conflict') add(`${r.service}: port ${r.port} is taken`, r.service)
      if (r.hand?.length) add(`${r.service} was started by hand, outside porlocal`, r.service)
      if (r.process?.status === 'exited' && r.process.exitCode) add(`${r.service} exited with code ${r.process.exitCode}`, r.service)
      if (r.process?.ownerLostAt && isRunning(r.process.status)) add(`${r.service}: its owner is gone, it stops soon`, r.service)
    }
    for (const z of hand) add(`${z.name} (PID ${z.pid}) started by hand${z.orphan ? ', orphan' : ''}`)
  }
  return issues
}

export function groupCounts(g: GroupView): { running: number; total: number } {
  const rows = g.checkouts.flatMap((v) => v.services)
  return { running: rows.filter((r) => (r.process && isRunning(r.process.status)) || r.hand?.length).length, total: rows.length }
}

/** Shown in full: something runs there, or needs a look. The rest is listed as idle, one line each. */
export const isActive = (g: GroupView) => groupCounts(g).running > 0 || groupIssues(g).length > 0
