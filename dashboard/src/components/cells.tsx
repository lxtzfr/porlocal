import { Code, Text } from '@mantine/core'
import type { ReactNode } from 'react'

export const Cmd = ({ children }: { children: string }) => <Code>{children}</Code>

export function Empty({ children }: { children: ReactNode }) {
  return <Text size="sm" c="dimmed" px="md" py="sm">{children}</Text>
}

/** A state's colour; always next to words saying it. Grey stays visible on both themes. */
export function Dot({ color }: { color: string }) {
  return <span className="dot" style={{ backgroundColor: color === 'gray' ? 'var(--mantine-color-gray-5)' : `var(--mantine-color-${color}-filled)` }} />
}
