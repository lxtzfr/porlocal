import { ActionIcon, Container, Group, Popover, Stack, Text, Tooltip, UnstyledButton, useComputedColorScheme, useMantineColorScheme } from '@mantine/core'
import { IconAnchor, IconChevronRight, IconMoon, IconSun } from '@tabler/icons-react'
import { Link, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { targetKey } from '../highlight'
import { useProjects } from '../projects'
import { Dot } from './cells'

function ThemeToggle() {
  const { setColorScheme } = useMantineColorScheme()
  const scheme = useComputedColorScheme('light')
  return (
    <Tooltip label="Toggle theme">
      <ActionIcon variant="subtle" color="gray" aria-label="Toggle theme" onClick={() => setColorScheme(scheme === 'dark' ? 'light' : 'dark')}>
        {scheme === 'dark' ? <IconSun size={18} stroke={1.6} /> : <IconMoon size={18} stroke={1.6} />}
      </ActionIcon>
    </Tooltip>
  )
}

/** Every issue of the machine, each a link to its line in its project's page. */
function Issues() {
  const { projects } = useProjects()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const all = projects.flatMap((p) => p.issues.map((i) => ({ p, i })))
  if (!all.length) return null
  return (
    <Popover opened={open} onChange={setOpen} position="bottom-end" width={420} shadow="md">
      <Popover.Target>
        <UnstyledButton onClick={() => setOpen((o) => !o)}>
          <Group gap={6} wrap="nowrap">
            <Dot color="red" />
            <Text size="sm" c="red" fw={600}>{all.length} to look at</Text>
          </Group>
        </UnstyledButton>
      </Popover.Target>
      <Popover.Dropdown p={0}>
        <Stack gap={0}>
          {all.map(({ p, i }) => (
            <UnstyledButton key={i.key} className="attention-line" onClick={() => {
              setOpen(false)
              navigate({ to: '/p/$slug', params: { slug: p.slug }, search: { focus: targetKey(i.target) } })
            }}>
              <Text size="sm" truncate>{i.text}</Text>
              <Group gap={4} wrap="nowrap">
                <Text size="xs" c="dimmed" style={{ whiteSpace: 'nowrap' }}>{p.name}</Text>
                <IconChevronRight size={14} stroke={1.6} color="var(--mantine-color-dimmed)" />
              </Group>
            </UnstyledButton>
          ))}
        </Stack>
      </Popover.Dropdown>
    </Popover>
  )
}

/** Logo (home), then the machine in three words: running, issues, connection. */
export function AppHeader({ live }: { live: boolean }) {
  const { state } = useProjects()
  const s = state.data
  const running = s?.processes.filter((p) => p.status === 'ready' || p.status === 'starting').length ?? 0
  return (
    <Container size="lg" h="100%">
      <Group h="100%" justify="space-between" wrap="nowrap">
        <UnstyledButton component={Link} to="/">
          <Group gap={8} wrap="nowrap">
            <IconAnchor size={24} stroke={2} color="var(--mantine-color-blue-filled)" aria-hidden />
            <Text fw={700} size="lg">porlocal</Text>
          </Group>
        </UnstyledButton>
        <Group gap="lg" wrap="nowrap">
          {s && (
            <Group gap={6} wrap="nowrap">
              <Dot color={running ? 'teal' : 'gray'} />
              <Text size="sm">{running} running</Text>
            </Group>
          )}
          <Issues />
          <Tooltip label={live ? `Connected · last change ${new Date(state.dataUpdatedAt).toLocaleTimeString()}` : 'Reconnecting to the daemon…'}>
            <Group gap={6} wrap="nowrap">
              <Dot color={live ? 'teal' : 'red'} />
              <Text size="sm" c={live ? 'dimmed' : 'red'}>{live ? 'live' : 'offline'}</Text>
            </Group>
          </Tooltip>
          <ThemeToggle />
        </Group>
      </Group>
    </Container>
  )
}
