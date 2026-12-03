import { Badge, Group, Paper, Text } from '@mantine/core'
import { IconArrowRight, IconDeviceMobile } from '@tabler/icons-react'
import type { StateResponse } from '../../../src/api'

/** Device port mappings (`adb reverse`); only there when a device or a binding is. */
export function DevicesPanel({ state }: { state: StateResponse }) {
  if (!state.devices.length && !state.bindings.length) return null
  return (
    <Paper withBorder className="card">
      <Group justify="space-between" wrap="nowrap" className="card-head row">
        <Group gap={8} wrap="nowrap">
          <IconDeviceMobile size={18} stroke={1.6} color="var(--mantine-color-dimmed)" />
          <Text fw={600} size="sm">Devices</Text>
        </Group>
        <Group gap={6}>
          {state.devices.length
            ? state.devices.map((d) => <Badge key={d} variant="light" color="teal" tt="none">{d}</Badge>)
            : <Text size="sm" c="dimmed">none connected</Text>}
        </Group>
      </Group>
      {state.bindings.map((b) => (
        <div key={`${b.device}/${b.devicePort}`} className="device-line">
          <Text size="sm" fw={600}>{b.service}</Text>
          <Group gap={6} wrap="nowrap">
            <Text size="sm" ff="monospace">device :{b.devicePort}</Text>
            <IconArrowRight size={14} color="var(--mantine-color-dimmed)" />
            <Text size="sm" ff="monospace">host :{b.hostPort ?? '?'}</Text>
          </Group>
          <Text size="sm" c="dimmed" truncate>{b.device === 'all' ? 'every device' : b.device}</Text>
          <Text size="xs" c="dimmed" ff="monospace" truncate="start">{b.workspace}</Text>
        </div>
      ))}
    </Paper>
  )
}
