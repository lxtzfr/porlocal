import type { GroupView } from '../../src/projectView'
import { isRunning } from './format'

export function groupCounts(g: Pick<GroupView, 'checkouts'>): { running: number; total: number } {
  const rows = g.checkouts.flatMap((v) => v.services)
  // A dev process started by hand outside any service still makes the project active.
  const loose = g.checkouts.reduce((n, v) => n + v.hand.length, 0)
  return { running: rows.filter((r) => (r.process && isRunning(r.process.status)) || r.hand?.length).length + loose, total: rows.length }
}
