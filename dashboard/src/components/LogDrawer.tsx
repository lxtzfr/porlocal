import { Code, Drawer, Group, ScrollArea, Text } from '@mantine/core'
import { IconFileText } from '@tabler/icons-react'
import { useEffect, useRef } from 'react'
import { useDaemonState, useLogStream } from '../api'

// Follows the end of the log while the reader is at the bottom; scrolling up stops following.
export function LogDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const logs = useLogStream(id)
  const name = useDaemonState().data?.processes.find((p) => p.id === id)?.name ?? id
  const viewport = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  useEffect(() => {
    follow.current = true
  }, [id])
  useEffect(() => {
    const v = viewport.current
    if (v && follow.current) v.scrollTop = v.scrollHeight
  }, [logs.text])
  return (
    <Drawer
      opened={id !== null}
      onClose={onClose}
      position="right"
      size="70%"
      title={
        <Group gap={8} wrap="nowrap">
          <IconFileText size={18} stroke={1.6} />
          <Code>{name}</Code>
          {logs.error && <Text c="yellow" size="sm">{logs.error}</Text>}
        </Group>
      }
    >
      <ScrollArea h="calc(100vh - 90px)" viewportRef={viewport}
        onScrollPositionChange={({ y }) => {
          const v = viewport.current
          if (v) follow.current = y + v.clientHeight >= v.scrollHeight - 20
        }}>
        <pre className="log">{logs.text || '(empty)'}</pre>
      </ScrollArea>
    </Drawer>
  )
}
