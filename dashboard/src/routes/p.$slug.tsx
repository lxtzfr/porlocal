import { Anchor, Group, Stack, Text, Title } from '@mantine/core'
import { IconArrowLeft } from '@tabler/icons-react'
import { createFileRoute, Link } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { LogDrawer } from '../components/LogDrawer'
import { SlotSection, toSections } from '../components/SlotSection'
import { HighlightProvider, useFlash } from '../highlight'
import { useProjects } from '../projects'
import { MAIN_SLOT } from '../../../src/projectView'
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

/** A project in full, worktree by worktree (the main one, each slot, the others), a card per repo, service by service. */
function ProjectPage() {
  const { slug } = Route.useParams()
  const { focus } = Route.useSearch()
  const { state, machine, groups, projects } = useProjects()
  const [logId, setLogId] = useState<string | null>(null)
  // Without the machine feed, every project would look gone.
  if (!state.data || !machine.data) return <Waiting />
  const p = projects.find((x) => x.slug === slug)
  if (!p) {
    return (
      <Stack gap="md">
        <Back />
        <Text c="dimmed">No project <b>{slug}</b> here (anymore).</Text>
      </Stack>
    )
  }
  // Only the worktrees with something to run in them.
  const sections = toSections(p.groups).filter((s) => s.checkouts.some((x) => x.view.services.length || x.view.hand.length))
  return (
    <HighlightProvider>
      <Focus focus={focus} ready />
      <Stack gap="md">
        <Back />
        <Title order={2}>{p.name}</Title>
        <Stack gap={40} mt="xs">
          {sections.map((s) => (
            <SlotSection key={s.key} s={s} all={groups} prefix={p.prefix} heading={sections.length > 1 || s.slot !== MAIN_SLOT || s.checkouts.length > 1} onLogs={setLogId} />
          ))}
        </Stack>
      </Stack>
      <LogDrawer id={logId} onClose={() => setLogId(null)} />
    </HighlightProvider>
  )
}
