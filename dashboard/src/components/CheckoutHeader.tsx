import { ActionIcon, Anchor, Badge, Group, Stack, Text, Tooltip } from '@mantine/core'
import { IconArrowLeft, IconArrowRight, IconBrandGit, IconBrandVscode, IconGitBranch } from '@tabler/icons-react'
import type { Checkout, CheckoutLink, LinkStatus } from '../../../src/api'
import { groupOf, targetLabel, type CheckoutView, type GroupView } from '../../../src/projectView'
import { useHighlighter } from '../highlight'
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
    <Tooltip label={leaves ? `${tip}. Points out of this group, at ${outside.label}: wanted, or a missing git-slot link?` : tip} multiline maw={420}>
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

/** The repo's page on its host (GitHub, GitLab…): one icon for all, the host on hover. */
function RemoteLink({ url }: { url: string }) {
  const host = (() => { try { return new URL(url).hostname } catch { return 'its remote' } })()
  return (
    <Tooltip label={`Open on ${host}`}>
      <ActionIcon component="a" href={url} target="_blank" rel="noopener" variant="subtle" color="gray" aria-label={`Open on ${host}`}>
        <IconBrandGit size={18} stroke={1.6} />
      </ActionIcon>
    </Tooltip>
  )
}

export function CheckoutTools({ c }: { c: Checkout }) {
  return (
    <Group gap={2} wrap="nowrap">
      <CheckoutActions c={c} />
      {c.remote && <RemoteLink url={c.remote.url} />}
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
