import { Group, Paper, Text, UnstyledButton } from '@mantine/core'
import { IconAlertTriangle, IconChevronRight } from '@tabler/icons-react'
import type { Issue } from '../health'
import { useFlash } from '../highlight'

/** What needs a look, first on the page; a click goes to its line. */
export function Attention({ issues }: { issues: Issue[] }) {
  const flash = useFlash()
  if (!issues.length) return null
  return (
    <Paper withBorder className="attention" id="attention">
      <Group gap={8} className="attention-head">
        <IconAlertTriangle size={18} stroke={1.8} color="var(--mantine-color-red-filled)" />
        <Text fw={600} size="sm">Needs attention</Text>
        <Text size="sm" c="dimmed">{issues.length}</Text>
      </Group>
      {issues.map((i) => (
        <UnstyledButton key={i.key} className="attention-line" onClick={() => flash(i.target)}>
          <Text size="sm" truncate>{i.text}</Text>
          <Group gap={4} wrap="nowrap">
            <Text size="xs" c="dimmed" truncate>{i.where}</Text>
            <IconChevronRight size={14} stroke={1.6} color="var(--mantine-color-dimmed)" />
          </Group>
        </UnstyledButton>
      ))}
    </Paper>
  )
}
