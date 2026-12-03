import { Anchor, Group, Stack, Text, Title } from '@mantine/core'
import { IconArrowLeft } from '@tabler/icons-react'
import { createFileRoute, Link } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { Attention } from '../components/Attention'
import { GroupCard } from '../components/GroupCard'
import { LogDrawer } from '../components/LogDrawer'
import { HighlightProvider, useFlash } from '../highlight'
import { useProjects } from '../projects'
import { Waiting } from './index'

export const Route = createFileRoute('/p/$slug')({
  component: ProjectPage,
  // `focus`: the row an issue clicked elsewhere points at (`<workspace>|<service>`), scrolled to on arrival.
  validateSearch: (s: Record<string, unknown>): { focus?: string } => (typeof s.focus === 'string' ? { focus: s.focus } : {}),
})

function Focus({ focus, ready }: { focus?: string; ready: boolean }) {
  const flash = useFlash()
  useEffect(() => {
    if (!focus || !ready) return
    const cut = focus.lastIndexOf('|')
    const t = setTimeout(() => flash({ workspace: focus.slice(0, cut), service: focus.slice(cut + 1) || undefined }), 200)
    return () => clearTimeout(t)
  }, [focus, ready])
  return null
}

const Back = () => (
  <Anchor component={Link} to="/" size="sm" c="dimmed">
    <Group gap={4}><IconArrowLeft size={14} />All projects</Group>
  </Anchor>
)

/** A project in full: what needs a look, then each of its groups of repos, service by service. */
function ProjectPage() {
  const { slug } = Route.useParams()
  const { focus } = Route.useSearch()
  const { state, groups, projects } = useProjects()
  const [logId, setLogId] = useState<string | null>(null)
  if (!state.data) return <Waiting />
  const p = projects.find((x) => x.slug === slug)
  if (!p) {
    return (
      <Stack gap="md">
        <Back />
        <Text c="dimmed">No project <b>{slug}</b> here (anymore).</Text>
      </Stack>
    )
  }
  return (
    <HighlightProvider>
      <Focus focus={focus} ready />
      <Stack gap="md">
        <Back />
        <Group justify="space-between" align="baseline">
          <Title order={2}>{p.name}</Title>
          {p.total > 0 && <Text c="dimmed">{p.running}/{p.total} running</Text>}
        </Group>
        <Attention issues={p.issues} />
        {p.groups.map((g) => <GroupCard key={g.group.id} group={g} all={groups} prefix={p.prefix} onLogs={setLogId} />)}
      </Stack>
      <LogDrawer id={logId} onClose={() => setLogId(null)} />
    </HighlightProvider>
  )
}
