import { ActionIcon, Container, Group, Text, Tooltip, UnstyledButton, useComputedColorScheme, useMantineColorScheme } from '@mantine/core'
import { IconAnchor, IconMoon, IconSun } from '@tabler/icons-react'
import { Link } from '@tanstack/react-router'
import type { LocalNamesStatus } from '../../../src/api'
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

/** The local names (`http://web-2.acme.localhost`): served or not, and whether apps' `.env.local` use them. */
function Names({ names }: { names: LocalNamesStatus }) {
  const { proxy, hosts } = names
  const [color, word, tip] = !proxy.listening
    ? ['gray', 'no names', `Services are on their ports only: ${proxy.error ?? 'the proxy is starting'}.`]
    : !names.active
      ? ['yellow', 'names: browsers', hosts.helper === 'unsupported'
          ? 'Names open in browsers. Apps keep ports in .env.local (no hosts helper on this OS).'
          : `Names open in browsers. For Node and .NET to resolve them too, and .env.local to use them: porlocal hosts install (one Windows prompt).${hosts.helper === 'other' ? ' (Installed for another porlocal home.)' : ''}`]
      : hosts.error || !hosts.inSync
        ? ['yellow', 'names', `.env.local uses the names, but the hosts file is not in step: ${hosts.error ?? 'being written'}.`]
        : ['teal', 'names', `Every HTTP service has a name without a port (proxy on 127.0.0.1:${proxy.port}, hosts file in step); .env.local uses them.`]
  return (
    <Tooltip label={tip} multiline maw={360}>
      <Group gap={6} wrap="nowrap">
        <Dot color={color} />
        <Text size="sm" c={color === 'teal' ? 'dimmed' : undefined}>{word}</Text>
      </Group>
    </Tooltip>
  )
}

/** Logo (home), then the machine in a few words: running, names, connection. */
export function AppHeader({ live }: { live: boolean }) {
  const { state } = useProjects()
  const s = state.data
  const running = s?.processes.filter((p) => p.status === 'ready' || p.status === 'starting').length ?? 0
  return (
    <Container size="md" h="100%">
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
          {s?.names && <Names names={s.names} />}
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
