import { Anchor, Code, Text, Tooltip } from '@mantine/core'
import { IconExternalLink } from '@tabler/icons-react'
import type { ReactNode } from 'react'

export const Cmd = ({ children }: { children: string }) => <Code>{children}</Code>

export function Empty({ children }: { children: ReactNode }) {
  return <Text size="sm" c="dimmed" px="md" py="sm">{children}</Text>
}

/** A state's colour; always next to words saying it. Grey stays visible on both themes. */
export function Dot({ color }: { color: string }) {
  return <span className="dot" style={{ backgroundColor: color === 'gray' ? 'var(--mantine-color-gray-5)' : `var(--mantine-color-${color}-filled)` }} />
}

/** A service's link: an icon to its local name while the proxy serves it (`url` is `http://<host>`, said in the
 *  tooltip), else `:<port>`. */
export function ServiceLink({ url, port }: { url: string; port: number }) {
  const named = !url.startsWith('http://localhost:')
  return (
    <Tooltip label={named ? `${url} · port ${port}` : url} openDelay={400}>
      <Anchor href={url} target="_blank" rel="noopener" size="sm" ff="monospace" className="port" miw={0} aria-label={named ? url : undefined} onClick={(e) => e.stopPropagation()}>
        {!named && <span className="port-text">:{port}</span>}
        <IconExternalLink size={named ? 15 : 13} stroke={1.8} style={{ flex: 'none' }} />
      </Anchor>
    </Tooltip>
  )
}
