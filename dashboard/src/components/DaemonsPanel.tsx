import { Anchor, Group, Paper, Text, Tooltip } from '@mantine/core'
import { IconExternalLink, IconServer2 } from '@tabler/icons-react'
import type { DaemonInfo, DaemonState } from '../../../src/api'
import { Dot } from './cells'

const STATE: Record<DaemonState | 'unknown', { color: string; word: string; tip: string }> = {
  running: { color: 'teal', word: 'running', tip: 'Answers its health check.' },
  busy: { color: 'yellow', word: 'busy', tip: 'Took the connection but did not answer in time: alive, blocked for now.' },
  down: { color: 'red', word: 'not answering', tip: 'Its process is alive but its port refuses connections or answers another program.' },
  stale: { color: 'orange', word: 'stale', tip: 'Runs an older build than the one on disk: porlocal daemon restart.' },
  unknown: { color: 'gray', word: 'checking', tip: 'Its first health check has not answered yet.' },
}

function DaemonLine({ d }: { d: DaemonInfo }) {
  const s = STATE[d.state ?? 'unknown']
  return (
    <div className="daemon-line">
      <Tooltip label={s.tip} openDelay={300}>
        <span className="daemon-dot"><Dot color={s.color} /></span>
      </Tooltip>
      <Group gap={8} wrap="nowrap" miw={0}>
        {d.page
          ? (
              <Anchor href={d.url} target="_blank" rel="noopener" size="sm" fw={500} style={{ whiteSpace: 'nowrap' }}>
                {d.name} <IconExternalLink size={12} stroke={1.8} style={{ verticalAlign: -1 }} />
              </Anchor>
            )
          : <Text size="sm" fw={500} style={{ whiteSpace: 'nowrap' }}>{d.name}</Text>}
        {d.self && <Text size="xs" c="dimmed" truncate>this dashboard</Text>}
        {/* Running is the dot alone (as a project's services): only a state to look at gets its word. */}
        {d.state !== 'running' && <Text size="xs" c={s.color} style={{ whiteSpace: 'nowrap' }}>{s.word}</Text>}
      </Group>
      <Text size="xs" c="dimmed" ff="monospace">{d.version}</Text>
      <Tooltip label={`${d.url} · PID ${d.pid}`} openDelay={400}>
        <Text size="sm" ff="monospace" c="dimmed">:{d.port}</Text>
      </Tooltip>
    </div>
  )
}

/**
 * The local daemons announced to porlocal (brain, ...): alive and answering, one click to the ones with a page.
 * porlocal itself only when it needs a look (stale): this page is its own, running.
 */
export function DaemonsPanel({ daemons }: { daemons: DaemonInfo[] }) {
  const shown = daemons.filter((d) => !d.self || d.state !== 'running')
  if (!shown.length) return null
  return (
    <Paper withBorder className="daemons">
      <Group gap={8} wrap="nowrap" mb={4}>
        <IconServer2 size={16} stroke={1.6} color="var(--mantine-color-dimmed)" />
        <Text size="sm" fw={600} c="dimmed">Daemons</Text>
      </Group>
      {shown.map((d) => <DaemonLine key={d.pid} d={d} />)}
    </Paper>
  )
}
