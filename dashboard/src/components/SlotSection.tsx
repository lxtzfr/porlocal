import { Badge, Group, Paper, Stack, Title, Tooltip } from '@mantine/core'
import { MAIN_SLOT, type CheckoutView, type GroupView } from '../../../src/projectView'
import { useNow } from '../api'
import { isRunning } from '../format'
import { targetKey, useIsHighlighted } from '../highlight'
import { Branch, CheckoutTools, Links, RepoName, type Ctx } from './CheckoutHeader'
import { HandLine, ServiceLine } from './ServiceLine'

/** A checkout and the group it belongs to (its links are judged against that group). */
export interface Placed {
  view: CheckoutView
  group: GroupView
}

/** A project's checkouts in one worktree: the main one, slot n, or one outside the slots. */
export interface Section {
  key: string
  slot: number | null
  checkouts: Placed[]
}

/** Main first, then the slots in order, then the worktrees outside the slot layout. */
export function toSections(groups: GroupView[]): Section[] {
  const byKey = new Map<string, Section>()
  for (const group of groups) {
    for (const view of group.checkouts) {
      const slot = view.checkout.slot
      const key = slot === null ? `main:${view.checkout.path}` : `slot:${slot}`
      const s = byKey.get(key) ?? { key, slot, checkouts: [] }
      s.checkouts.push({ view, group })
      byKey.set(key, s)
    }
  }
  const rank = (s: Section) => (s.slot === null ? Number.MAX_SAFE_INTEGER : s.slot)
  return [...byKey.values()].sort((a, b) => rank(a) - rank(b) || a.key.localeCompare(b.key))
}

const isEmpty = (v: CheckoutView) => !v.services.length && !v.hand.length

/** Something of it runs: only then do its env links matter (a stale one, one leaving its group). */
const isLive = (v: CheckoutView) => v.hand.length > 0 || v.services.some((r) => (r.process && isRunning(r.process.status)) || r.hand?.length)

/** The worktree's name, as git would say it: the main worktree, `worktree 1`, a worktree outside the slots by its folder. */
function Heading({ s }: { s: Section }) {
  const first = s.checkouts[0]!.view.checkout
  const free = s.checkouts.every((x) => x.view.checkout.free)
  const folder = first.path.split('/').pop() ?? first.path
  const title = s.slot === MAIN_SLOT ? 'Main worktree' : s.slot !== null ? `Worktree ${s.slot}` : `Worktree ${folder}`
  return (
    <Group gap="sm" wrap="nowrap" miw={0}>
      <Title order={4}>{title}</Title>
      {free && (
        <Tooltip label="On no branch: free for the next ticket">
          <Badge variant="light" color="gray" size="sm" tt="none">free</Badge>
        </Tooltip>
      )}
    </Group>
  )
}

/** A repo with something to run: its name and branch, its links while it runs, then one line per service. */
function RepoCard({ x, ctx, onLogs }: { x: Placed; ctx: Ctx; onLogs: (id: string) => void }) {
  const now = useNow()
  const c = x.view.checkout
  const lit = useIsHighlighted(c.path)
  return (
    <Paper withBorder className="card">
      <div className="card-head" data-target={targetKey({ workspace: c.path })} data-lit={lit || undefined}>
        <Group justify="space-between" wrap="nowrap" gap="md">
          <Group gap="sm" wrap="nowrap" miw={0}>
            <RepoName c={c} strong prefix={ctx.prefix} />
            {c.branch && <Branch name={c.branch} issueUrl={c.issueUrl} />}
          </Group>
          <CheckoutTools c={c} />
        </Group>
        {isLive(x.view) && <Links c={c} ctx={ctx} />}
      </div>
      {x.view.services.map((r) => <ServiceLine key={r.service} workspace={c.path} r={r} now={now} onLogs={onLogs} />)}
      {x.view.hand.map((z) => <HandLine key={z.pid} z={z} />)}
    </Paper>
  )
}

/** One worktree of the project: a heading, a card per repo with something to run; nothing when none has. */
export function SlotSection({ s, all, prefix, heading, onLogs }: { s: Section; all: GroupView[]; prefix: string | null; heading: boolean; onLogs: (id: string) => void }) {
  const views = all.flatMap((g) => g.checkouts)
  const ctxOf = (x: Placed): Ctx => ({ all, views, group: x.group, prefix })
  const busy = s.checkouts.filter((x) => !isEmpty(x.view))
  // A repo with nothing to run has nothing to show here.
  if (!busy.length) return null
  return (
    <Stack gap="sm">
      {heading && <Heading s={s} />}
      {busy.map((x) => <RepoCard key={x.view.checkout.path} x={x} ctx={ctxOf(x)} onLogs={onLogs} />)}
    </Stack>
  )
}
