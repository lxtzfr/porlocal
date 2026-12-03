import { Group, Paper, Text, Tooltip } from '@mantine/core'
import type { GroupView } from '../../../src/projectView'
import { useNow } from '../api'
import { groupCounts } from '../health'
import { targetKey, useIsHighlighted } from '../highlight'
import { Branch, CheckoutHeader, CheckoutTools, Links, RepoName, SlotBadge, type Ctx } from './CheckoutHeader'
import { strip } from '../projects'
import { HandLine, ServiceLine } from './ServiceLine'

const KIND_LABEL = { workspace: 'workspace', linked: 'linked repos', solo: null } as const

/** `2/3 running`: a card's state without reading its lines. */
export function Count({ group }: { group: GroupView }) {
  const { running, total } = groupCounts(group)
  if (!total) return null
  return <Text size="sm" c={running ? undefined : 'dimmed'} style={{ whiteSpace: 'nowrap' }}>{running}/{total} running</Text>
}

/**
 * A project: its header, then one line per service. A group of several checkouts (a workspace, linked repos, a
 * ticket's slots) has a sub-header per checkout; a solo repo's header is its checkout's.
 */
export function GroupCard({ group, all, onLogs, prefix = null }: { group: GroupView; all: GroupView[]; onLogs: (id: string) => void; prefix?: string | null }) {
  const now = useNow()
  const ctx: Ctx = { all, views: all.flatMap((g) => g.checkouts), group, prefix }
  const g = group.group
  const only = group.checkouts.length === 1 ? group.checkouts[0]! : null
  const lit = useIsHighlighted(only?.checkout.path ?? '')
  const kind = KIND_LABEL[g.kind]
  return (
    <Paper withBorder className="card">
      <div className="card-head" data-target={only ? targetKey({ workspace: only.checkout.path }) : undefined} data-lit={lit || undefined}>
        <Group justify="space-between" wrap="nowrap" gap="md">
          <Group gap="sm" wrap="nowrap" miw={0}>
            {only ? <RepoName c={only.checkout} strong prefix={prefix} /> : <Text fw={700} truncate>{strip(g.label, prefix)}</Text>}
            {kind && (
              <Tooltip label={g.workspace ? `Umbrella project: its repos live in the workspace repo ${g.workspace}` : 'Repos linked by their env, without a workspace repo'} multiline maw={420}>
                <Text size="xs" c="dimmed" style={{ cursor: 'default' }}>{kind}</Text>
              </Tooltip>
            )}
            {only && <SlotBadge c={only.checkout} inGroup={false} />}
            {(only?.checkout.branch ?? g.branch) && <Branch name={(only?.checkout.branch ?? g.branch)!} issueUrl={only?.checkout.issueUrl ?? g.issueUrl} />}
          </Group>
          <Group gap="sm" wrap="nowrap">
            <Count group={group} />
            {only && <CheckoutTools c={only.checkout} />}
          </Group>
        </Group>
        {only && <Links c={only.checkout} ctx={ctx} />}
      </div>
      {group.checkouts.map((v) => (
        <div key={v.checkout.path}>
          {!only && <CheckoutHeader v={v} ctx={ctx} />}
          {v.services.map((r) => <ServiceLine key={r.service} workspace={v.checkout.path} r={r} now={now} onLogs={onLogs} />)}
          {v.hand.map((z) => <HandLine key={z.pid} z={z} />)}
          {!v.services.length && !v.hand.length && <Text size="sm" c="dimmed" className="line-empty">Nothing declared or running here.</Text>}
        </div>
      ))}
    </Paper>
  )
}
