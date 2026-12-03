import { Anchor, Group, Paper, Stack, Text } from '@mantine/core'
import { IconChevronRight, IconExternalLink } from '@tabler/icons-react'
import { useNavigate } from '@tanstack/react-router'
import type { KeyboardEvent } from 'react'
import type { Project } from '../projects'
import { isRunning } from '../format'
import { Dot } from './cells'

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

function useOpen(p: Project) {
  const navigate = useNavigate()
  return {
    role: 'link',
    tabIndex: 0,
    onClick: () => navigate({ to: '/p/$slug', params: { slug: p.slug }, search: {} }),
    onKeyDown: (e: KeyboardEvent) => e.key === 'Enter' && navigate({ to: '/p/$slug', params: { slug: p.slug }, search: {} }),
  }
}

/** What runs in a project, each one click from its page: the home page shows nothing else of it. */
function running(p: Project) {
  const several = p.groups.flatMap((g) => g.checkouts).length > 1
  return p.groups.flatMap((g) =>
    g.checkouts.flatMap((v) =>
      v.services
        .filter((r) => r.process && isRunning(r.process.status))
        .map((r) => ({ key: v.checkout.path + r.service, service: r.service, repo: several ? v.checkout.label : null, port: r.port, starting: r.process!.status === 'starting' })),
    ),
  )
}

export function ProjectCard({ p }: { p: Project }) {
  const open = useOpen(p)
  const repos = p.groups.flatMap((g) => g.checkouts).length
  const lines = running(p)
  return (
    <Paper withBorder className="pcard" {...open}>
      <Group justify="space-between" wrap="nowrap">
        <Group gap={8} wrap="nowrap" miw={0}>
          <Dot color={p.issues.length ? 'red' : p.running ? 'teal' : 'gray'} />
          <Text fw={700} size="lg" truncate>{p.name}</Text>
        </Group>
        <IconChevronRight size={18} stroke={1.6} color="var(--mantine-color-dimmed)" />
      </Group>
      <Group gap="md" mt={2} mb={lines.length ? 'sm' : 0}>
        {p.total > 0 && <Text size="sm" c="dimmed">{p.running}/{p.total} running</Text>}
        {repos > 1 && <Text size="sm" c="dimmed">{plural(repos, 'repo')}</Text>}
        {p.issues.length > 0 && <Text size="sm" c="red" fw={600}>{p.issues.length} to look at</Text>}
      </Group>
      {lines.length > 0 && (
        <Stack gap={0} className="pcard-services">
          {lines.map((l) => (
            <div key={l.key} className="pcard-line">
              <Dot color={l.starting ? 'yellow' : 'teal'} />
              <Text size="sm" fw={500} truncate>
                {l.service}
                {l.repo && <Text span size="xs" c="dimmed"> · {l.repo}</Text>}
              </Text>
              {l.port !== null && (
                <Anchor href={`http://localhost:${l.port}`} target="_blank" rel="noopener" size="sm" ff="monospace" className="port" onClick={(e) => e.stopPropagation()}>
                  :{l.port}
                  <IconExternalLink size={13} stroke={1.8} />
                </Anchor>
              )}
            </div>
          ))}
        </Stack>
      )}
    </Paper>
  )
}

/** A project where nothing runs and nothing is wrong: its name, how big it is. */
export function IdleCard({ p }: { p: Project }) {
  const open = useOpen(p)
  const repos = p.groups.flatMap((g) => g.checkouts).length
  return (
    <Paper withBorder className="pcard idle" {...open}>
      <Text fw={600} size="sm" truncate>{p.name}</Text>
      <Text size="xs" c="dimmed">
        {p.total ? plural(p.total, 'service') : 'no service'}
        {repos > 1 ? ` · ${plural(repos, 'repo')}` : ''}
      </Text>
    </Paper>
  )
}
