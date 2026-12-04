import { ActionIcon, Anchor, Badge, Group, Stack, Text, Tooltip } from '@mantine/core'
import { IconArrowLeft, IconArrowRight, IconBrandVscode, IconGitBranch } from '@tabler/icons-react'
import type { ReactNode } from 'react'
import type { Checkout, CheckoutLink, LinkStatus } from '../../../src/api'
import { groupOf, slotLabel, targetLabel, type CheckoutView, type GroupView } from '../../../src/projectView'
import { targetKey, useHighlighter, useIsHighlighted } from '../highlight'
import { strip } from '../projects'
import { CheckoutActions } from './CheckoutActions'

export const LINK: Record<LinkStatus, { color: string; tip: string }> = {
  ok: { color: 'gray', tip: 'Its target listens, .env.local points at it' },
  down: { color: 'gray', tip: 'Nothing listens on its target' },
  stale: { color: 'red', tip: '.env.local points elsewhere: the rewrite button of its checkout fixes it' },
  unresolved: { color: 'yellow', tip: 'No port known for its target: not declared, never leased' },
}

/** All the context a link chip needs: names, and the group it leaves. */
export interface Ctx {
  all: GroupView[]
  views: CheckoutView[]
  group: GroupView
  /** `veezbot/`, left out of the repo names inside its project's page. */
  prefix: string | null
}

export function Branch({ name, issueUrl }: { name: string; issueUrl: string | null }) {
  return (
    <Group gap={4} wrap="nowrap" miw={0}>
      <IconGitBranch size={14} stroke={1.6} color="var(--mantine-color-dimmed)" style={{ flex: 'none' }} />
      <Text size="sm" ff="monospace" c="dimmed" truncate>{name}</Text>
      {issueUrl && <Anchor href={issueUrl} target="_blank" rel="noopener" size="sm">#{issueUrl.split('/').pop()}</Anchor>}
    </Group>
  )
}

/** An env key pointing at another service: grey when fine, coloured only when something is wrong. */
function LinkChip({ l, ctx }: { l: CheckoutLink; ctx: Ctx }) {
  const outside = groupOf(ctx.all, l.workspace)
  const leaves = outside && outside.id !== ctx.group.group.id
  const hover = useHighlighter({ workspace: l.workspace, service: l.service })
  const tip = l.status === 'stale' ? `.env.local has ${l.written ?? 'nothing'}, should be ${l.expected}: the rewrite button of its checkout fixes it` : `${LINK[l.status].tip}${l.port ? ` (port ${l.port})` : ''}`
  return (
    <Tooltip label={leaves ? `${tip}. Points out of this group, at ${outside.label}: wanted, or a missing wt link?` : tip} multiline maw={420}>
      <Badge {...hover} style={{ cursor: 'default' }} size="sm" color={l.status === 'ok' && leaves ? 'yellow' : LINK[l.status].color} variant={l.status === 'ok' && !leaves ? 'default' : 'light'} leftSection={<IconArrowRight size={12} />} tt="none" fw={500}>
        {l.key} → {targetLabel(ctx.views, l.workspace, l.service)}
      </Badge>
    </Tooltip>
  )
}

type UsedBy = Checkout['usedBy'][number]

/** One chip per checkout using this one, its keys on hover; coloured by its worst link. */
function UsedByChip({ uses }: { uses: UsedBy[] }) {
  const u = uses[0]!
  const hover = useHighlighter({ workspace: u.workspace })
  const bad = uses.find((x) => x.status === 'stale' || x.status === 'unresolved')
  const status = bad?.status ?? 'ok'
  return (
    <Tooltip label={<Stack gap={2}>{uses.map((x) => <Text key={x.key} size="xs">{x.key}: {LINK[x.status].tip}</Text>)}</Stack>} multiline maw={420}>
      <Badge {...hover} style={{ cursor: 'default' }} size="sm" color={LINK[status].color} variant={status === 'ok' ? 'default' : 'light'} leftSection={<IconArrowLeft size={12} />} tt="none" fw={500}>
        used by {u.label}
      </Badge>
    </Tooltip>
  )
}

/** The repo by its remote (`TRA-SIM/server`), linked to its page; the folder name without one. Path on hover. */
export function RepoName({ c, strong, prefix }: { c: Checkout; strong?: boolean; prefix?: string | null }) {
  const props = { fw: strong ? 700 : 600, size: strong ? 'md' : 'sm', truncate: true } as const
  return (
    <Tooltip label={c.path} openDelay={400}>
      {c.remote
        ? <Anchor href={c.remote.url} target="_blank" rel="noopener" c="inherit" {...props}>{strip(c.remote.slug, prefix ?? null)}</Anchor>
        : <Text {...props}>{c.repo}</Text>}
    </Tooltip>
  )
}

/** Only what tells checkouts apart: `slot 2`, `main` beside a slot; nothing for a checkout outside the slot layout. */
export function SlotBadge({ c, inGroup }: { c: Checkout; inGroup: boolean }) {
  if (c.slot === null || (c.slot === 1 && !inGroup)) return null
  return <Badge variant="light" size="sm" tt="none" color={c.slot === 1 ? 'blue' : c.free ? 'gray' : 'grape'}>{slotLabel(c)}</Badge>
}

export function CheckoutTools({ c }: { c: Checkout }) {
  return (
    <Group gap={2} wrap="nowrap">
      <CheckoutActions c={c} />
      <Tooltip label="Open in VS Code">
        <ActionIcon component="a" href={`vscode://file/${c.path}`} variant="subtle" color="gray" aria-label="Open in VS Code">
          <IconBrandVscode size={18} stroke={1.6} />
        </ActionIcon>
      </Tooltip>
    </Group>
  )
}

/** Whether a checkout lies outside this group (its env points out of the workspace). */
const outsideOf = (ctx: Ctx, workspace: string) => {
  const g = groupOf(ctx.all, workspace)
  return !!g && g.id !== ctx.group.group.id
}

/** Only the links worth a look: broken, or live and pointing out of the group. A target not started is left out, like the ordinary ones. */
export function Links({ c, ctx }: { c: Checkout; ctx: Ctx }) {
  const worth = (s: LinkStatus, workspace: string) => s === 'stale' || s === 'unresolved' || (s === 'ok' && outsideOf(ctx, workspace))
  const uses = c.uses.filter((l) => worth(l.status, l.workspace))
  const users = [...new Set(c.usedBy.map((u) => u.workspace))]
    .map((w) => c.usedBy.filter((u) => u.workspace === w))
    .filter((us) => us.some((u) => worth(u.status, u.workspace)))
  if (!uses.length && !users.length) return null
  return (
    <Group gap={6}>
      {uses.map((l) => <LinkChip key={l.key + l.service} l={l} ctx={ctx} />)}
      {users.map((us) => <UsedByChip key={us[0]!.workspace} uses={us} />)}
    </Group>
  )
}

/** A checkout's line inside a group of several: name, slot, branch (when it differs), links, tools. */
export function CheckoutHeader({ v, ctx, right }: { v: CheckoutView; ctx: Ctx; right?: ReactNode }) {
  const c = v.checkout
  const g = ctx.group.group
  const lit = useIsHighlighted(c.path)
  return (
    <div className="sub" data-target={targetKey({ workspace: c.path })} data-lit={lit || undefined}>
      <Group justify="space-between" wrap="nowrap" gap="md">
        <Group gap="sm" wrap="nowrap" miw={0}>
          <RepoName c={c} prefix={ctx.prefix} />
          <SlotBadge c={c} inGroup={ctx.group.checkouts.some((x) => x.checkout.slot !== c.slot)} />
          {c.branch && c.branch !== g.branch && <Branch name={c.branch} issueUrl={c.issueUrl} />}
        </Group>
        <Group gap="sm" wrap="nowrap">
          {right}
          <CheckoutTools c={c} />
        </Group>
      </Group>
      <Links c={c} ctx={ctx} />
    </div>
  )
}
