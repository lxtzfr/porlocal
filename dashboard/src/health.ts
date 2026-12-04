import type { GroupView } from '../../src/projectView'
import { isRunning } from './format'

export function groupCounts(g: GroupView): { running: number; total: number } {
  const rows = g.checkouts.flatMap((v) => v.services)
  return { running: rows.filter((r) => (r.process && isRunning(r.process.status)) || r.hand?.length).length, total: rows.length }
}
