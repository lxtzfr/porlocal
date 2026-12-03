import { Alert, Group, Loader, Paper, SimpleGrid, Stack, Text } from '@mantine/core'
import { IconAlertTriangle } from '@tabler/icons-react'
import { createFileRoute } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { Cmd, Empty } from '../components/cells'
import { DevicesPanel } from '../components/DevicesPanel'
import { IdleCard, ProjectCard } from '../components/ProjectCard'
import { useProjects } from '../projects'

export const Route = createFileRoute('/')({ component: Home })

function Section({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  return (
    <Stack gap="xs">
      <Group gap={6}>
        <Text size="xs" fw={700} tt="uppercase" c="dimmed" style={{ letterSpacing: '0.05em' }}>{title}</Text>
        <Text size="xs" c="dimmed">{count}</Text>
      </Group>
      {children}
    </Stack>
  )
}

export function Waiting() {
  return (
    <Group justify="center" py="xl">
      <Loader size="sm" />
      <Text size="sm" c="dimmed">Waiting for the daemon…</Text>
    </Group>
  )
}

/** One card per project: what runs (its ports one click away) and what is wrong; the details are in its page. */
function Home() {
  const { state, machine, projects } = useProjects()
  if (!state.data) return <Waiting />
  const active = projects.filter((p) => p.running || p.issues.length)
  const idle = projects.filter((p) => !p.running && !p.issues.length)
  return (
    <Stack gap="xl">
      {machine.isError && (
        <Alert color="yellow" variant="light" icon={<IconAlertTriangle size={18} />}>
          Machine view unavailable: {machine.error.message}
        </Alert>
      )}
      {active.length > 0 && (
        <Section title="Active" count={active.length}>
          <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="md" style={{ alignItems: 'start' }}>
            {active.map((p) => <ProjectCard key={p.slug} p={p} />)}
          </SimpleGrid>
        </Section>
      )}
      {idle.length > 0 && (
        <Section title="Idle" count={idle.length}>
          <SimpleGrid cols={{ base: 2, sm: 3, lg: 4 }} spacing="sm">
            {idle.map((p) => <IdleCard key={p.slug} p={p} />)}
          </SimpleGrid>
        </Section>
      )}
      {!projects.length && (
        <Paper withBorder>
          <Empty>Nothing known yet: <Cmd>porlocal run &lt;service&gt;</Cmd> in a checkout.</Empty>
        </Paper>
      )}
      <DevicesPanel state={state.data} />
    </Stack>
  )
}
