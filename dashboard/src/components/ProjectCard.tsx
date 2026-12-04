import { Group, Paper, Stack, Text } from '@mantine/core'
import { IconChevronRight } from '@tabler/icons-react'
import { useNavigate } from '@tanstack/react-router'
import type { KeyboardEvent } from 'react'
import { processLabel, type CheckoutView } from '../../../src/projectView'
import type { Project } from '../projects'
import { isRunning } from '../format'
import { Dot, ServiceLink } from './cells'

function useOpen(p: Project) {
  const navigate = useNavigate()
  return {
    role: 'link',
    tabIndex: 0,
    onClick: () => navigate({ to: '/p/$slug', params: { slug: p.slug }, search: {} }),
    onKeyDown: (e: KeyboardEvent) => e.key === 'Enter' && navigate({ to: '/p/$slug', params: { slug: p.slug }, search: {} }),
  }
}

/** What runs in a project, each one click from its page: the home page shows nothing else of it. Started by hand: orange. */
function running(p: Project) {
  const several = p.groups.flatMap((g) => g.checkouts).length > 1
  // The repo only when it adds something: `api · server`, but `web` alone for the web repo's web service.
  const repoOf = (c: CheckoutView['checkout'], service: string) => (several && service !== c.repo ? c.label : null)
  return p.groups.flatMap((g) =>
    g.checkouts.flatMap((v) => [
      ...v.services
        .filter((r) => (r.process && isRunning(r.process.status)) || r.hand?.length)
        .map((r) => ({
          key: v.checkout.path + r.service,
          name: r.service,
          repo: repoOf(v.checkout, r.service),
          port: r.port,
          url: r.process?.url ?? null,
          color: r.hand?.length ? 'orange' : r.process!.status === 'starting' ? 'yellow' : 'teal',
        })),
      ...v.hand.map((z) => ({ key: `${v.checkout.path}#${z.pid}`, name: processLabel(z), repo: several ? v.checkout.label : null, port: z.ports[0] ?? null, url: null, color: 'orange' })),
    ]),
  )
}

/** A project: its name, then what runs in it; nothing more when it is idle. */
export function ProjectCard({ p }: { p: Project }) {
  const open = useOpen(p)
  const lines = running(p)
  return (
    <Paper withBorder className={lines.length ? 'pcard' : 'pcard idle'} {...open}>
      <Group justify="space-between" wrap="nowrap">
        <Group gap={8} wrap="nowrap" miw={0}>
          <Dot color={lines.length ? 'teal' : 'gray'} />
          <Text fw={700} size={lines.length ? 'lg' : 'md'} c={lines.length ? undefined : 'dimmed'} truncate>{p.name}</Text>
        </Group>
        <IconChevronRight size={18} stroke={1.6} color="var(--mantine-color-dimmed)" />
      </Group>
      {lines.length > 0 && (
        <Stack gap={0} mt="sm" className="pcard-services">
          {lines.map((l) => (
            <div key={l.key} className="pcard-line">
              <Dot color={l.color} />
              <Text size="sm" fw={500} truncate>
                {l.name}
                {l.repo && <Text span size="xs" c="dimmed"> · {l.repo}</Text>}
              </Text>
              {l.port !== null && <ServiceLink url={l.url ?? `http://localhost:${l.port}`} port={l.port} />}
            </div>
          ))}
        </Stack>
      )}
    </Paper>
  )
}
