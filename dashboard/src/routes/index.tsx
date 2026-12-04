import { Alert, Group, Loader, Paper, Stack, Text } from '@mantine/core'
import { IconAlertTriangle } from '@tabler/icons-react'
import { createFileRoute } from '@tanstack/react-router'
import { Cmd, Empty } from '../components/cells'
import { DaemonsPanel } from '../components/DaemonsPanel'
import { DevicesPanel } from '../components/DevicesPanel'
import { ProjectCard } from '../components/ProjectCard'
import { useProjects } from '../projects'

export const Route = createFileRoute('/')({ component: Home })

export function Waiting() {
  return (
    <Group justify="center" py="xl">
      <Loader size="sm" />
      <Text size="sm" c="dimmed">Waiting for the daemon…</Text>
    </Group>
  )
}

/** One card per project: what runs (its ports one click away); the details are in its page. */
function Home() {
  const { state, machine, projects } = useProjects()
  if (!state.data) return <Waiting />
  // Active first (the projects come sorted so); one with nothing declared for porlocal and nothing running is left out.
  const shown = projects.filter((p) => p.running || p.total > 0)
  return (
    <Stack gap="xl">
      {machine.isError && (
        <Alert color="yellow" variant="light" icon={<IconAlertTriangle size={18} />}>
          Machine view unavailable: {machine.error.message}
        </Alert>
      )}
      {machine.data?.daemons && <DaemonsPanel daemons={machine.data.daemons} />}
      {shown.length > 0 && (
        <Stack gap="md">
          {shown.map((p) => <ProjectCard key={p.slug} p={p} />)}
        </Stack>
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
