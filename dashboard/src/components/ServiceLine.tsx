import { ActionIcon, Anchor, Badge, Group, Menu, Stack, Text, Tooltip } from '@mantine/core'
import { IconDots, IconFileText, IconPin, IconPlayerPlay, IconPlayerStop, IconRefresh, IconTrash } from '@tabler/icons-react'
import type { ReactNode } from 'react'
import type { Zombie } from '../../../src/api'
import { processLabel, type Proc, type ServiceRow } from '../../../src/projectView'
import { serviceUrl } from '../../../src/urls'
import { useDaemonState, useProcessAction, useStartService, type ProcessAction } from '../api'
import { ago, isRunning } from '../format'
import { targetKey, useIsHighlighted } from '../highlight'
import { Dot, ServiceLink } from './cells'
import { KillButton } from './KillButton'

const icon = { size: 18, stroke: 1.6 }

/** One of the four fixed action places: the same action sits at the same place on every line. */
const Slot = ({ children }: { children?: ReactNode }) => <div className="slot">{children}</div>

function Action({ label, children, color, onClick, loading }: { label: string; children: ReactNode; color?: string; onClick: () => void; loading?: boolean }) {
  return (
    <Tooltip label={label}>
      <ActionIcon variant="subtle" color={color ?? 'gray'} onClick={onClick} loading={loading} aria-label={label}>
        {children}
      </ActionIcon>
    </Tooltip>
  )
}

function Port({ r }: { r: ServiceRow }) {
  const names = useDaemonState().data?.names
  if (r.port === null) return <Text size="sm" c="dimmed">—</Text>
  // A name only for what porlocal runs: the proxy never serves a server started by hand.
  const url = r.process?.url ?? (r.process ? serviceUrl(names, r.host, r.port) : `http://localhost:${r.port}`)
  return (
    <Group gap={6} wrap="nowrap" miw={0}>
      <ServiceLink url={url} port={r.port} />
    </Group>
  )
}

const Pill = ({ color, children }: { color: string; children: ReactNode }) => (
  <Badge color={color} variant="light" size="sm" tt="none" fw={500}>{children}</Badge>
)

/** Running, but not by porlocal: started in a terminal, an IDE, a script. */
function External({ orphan }: { orphan: boolean }) {
  const tip = orphan
    ? 'Started outside porlocal, and whatever started it is gone: porlocal neither stops nor restarts it'
    : 'Started outside porlocal (a terminal, an IDE): porlocal neither stops nor restarts it'
  return (
    <Tooltip label={tip} multiline maw={360}>
      <span><Pill color="orange">external{orphan ? ' · orphan' : ''}</Pill></span>
    </Tooltip>
  )
}

/** The state in words, in a pill (never colour alone), and the one detail worth seeing without hovering. */
function Status({ r, now }: { r: ServiceRow; now: number }) {
  const p = r.process
  if (r.hand?.length) return <External orphan={r.hand.some((z) => z.orphan)} />
  if (!p) return <Pill color="gray">not started</Pill>
  if (p.ownerLostAt && isRunning(p.status)) {
    const left = Math.max(0, Math.round((p.graceMs - (now - p.ownerLostAt)) / 1000))
    return <Pill color="red">owner gone · stops in {left}s</Pill>
  }
  if (p.status === 'exited') return <Pill color={p.exitCode ? 'red' : 'gray'}>exited{p.exitCode != null ? ` (${p.exitCode})` : ''}</Pill>
  return (
    <Group gap={4} wrap="nowrap">
      <Pill color={p.status === 'ready' ? 'teal' : p.status === 'starting' ? 'yellow' : 'gray'}>{p.status}</Pill>
      {isRunning(p.status) && !p.owner && (
        <Tooltip label="Kept: outlives whoever started it">
          <IconPin size={14} stroke={1.8} color="var(--mantine-color-dimmed)" />
        </Tooltip>
      )}
    </Group>
  )
}

function dotColor(r: ServiceRow): string {
  const p = r.process
  if (r.hand?.length) return 'orange'
  if (!p) return 'gray'
  if (p.ownerLostAt && isRunning(p.status)) return 'red'
  if (p.status === 'exited' && p.exitCode) return 'red'
  return p.status === 'ready' ? 'teal' : p.status === 'starting' ? 'yellow' : 'gray'
}

/** Command, owner and PIDs: on hover of the name, they are rarely what one looks for. */
function details(r: ServiceRow): ReactNode {
  const p = r.process
  const lines = [
    p?.cmd ?? r.run,
    p?.owner && `started by ${p.owner.name} (PID ${p.owner.pid})`,
    p && isRunning(p.status) && `PID ${p.pid}${p.root && p.root !== p.pid ? `, tree ${p.root}` : ''}`,
    p?.status === 'stopped' && p.stopReason,
    r.hand?.length && `external: ${r.hand.map((z) => `${processLabel(z)} (PID ${z.pid})`).join(', ')}`,
  ].filter(Boolean)
  return lines.length ? <Stack gap={2}>{lines.map((l) => <Text key={String(l)} size="xs" ff="monospace">{l}</Text>)}</Stack> : null
}

function Actions({ r, workspace, onLogs }: { r: ServiceRow; workspace: string; onLogs: (id: string) => void }) {
  const action = useProcessAction()
  const start = useStartService()
  const p = r.process
  if (r.hand?.length) {
    return (
      <div className="actions">
        <Slot>{r.hand.map((z) => <KillButton key={z.pid} pid={z.pid} name={z.name} checkout={z.checkout} />)}</Slot>
        <Slot /><Slot /><Slot />
      </div>
    )
  }
  if (!p) {
    return (
      <div className="actions">
        <Slot>{r.run && <Action label="Start" color="teal" onClick={() => start.mutate({ path: workspace, service: r.service })} loading={start.isPending}><IconPlayerPlay {...icon} /></Action>}</Slot>
        <Slot /><Slot /><Slot />
      </div>
    )
  }
  const run = (a: ProcessAction) => () => action.mutate({ action: a, id: p.id })
  const busy = (a: ProcessAction) => action.isPending && action.variables?.action === a
  const up = isRunning(p.status)
  const more = up ? (p.owner ? 'keep' : null) : 'forget'
  return (
    <div className="actions">
      <Slot>
        {up
          ? <Action label="Stop" color="red" onClick={run('stop')} loading={busy('stop')}><IconPlayerStop {...icon} /></Action>
          : <Action label="Start" color="teal" onClick={run('restart')} loading={busy('restart')}><IconPlayerPlay {...icon} /></Action>}
      </Slot>
      <Slot>{up && <Action label="Restart" onClick={run('restart')} loading={busy('restart')}><IconRefresh {...icon} /></Action>}</Slot>
      <Slot><Action label="Logs" onClick={() => onLogs(p.id)}><IconFileText {...icon} /></Action></Slot>
      <Slot>
        {more && (
          <Menu position="bottom-end" withinPortal>
            <Menu.Target>
              <ActionIcon variant="subtle" color="gray" aria-label="More" loading={busy('keep') || busy('forget')}><IconDots {...icon} /></ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              {more === 'keep'
                ? <Menu.Item leftSection={<IconPin size={14} />} onClick={run('keep')}>Keep running after {p.owner!.name} exits</Menu.Item>
                : <Menu.Item leftSection={<IconTrash size={14} />} color="red" onClick={run('forget')}>Forget this process</Menu.Item>}
            </Menu.Dropdown>
          </Menu>
        )}
      </Slot>
    </div>
  )
}

export function ServiceLine({ workspace, r, now, onLogs }: { workspace: string; r: ServiceRow; now: number; onLogs: (id: string) => void }) {
  const lit = useIsHighlighted(workspace, r.service)
  const p: Proc | undefined = r.process
  const tip = details(r)
  return (
    <div className="line" data-target={targetKey({ workspace, service: r.service })} data-lit={lit || undefined} data-idle={!(p && isRunning(p.status)) && !r.hand?.length || undefined}>
      <Dot color={dotColor(r)} />
      <Tooltip label={tip} disabled={!tip} multiline maw={640} openDelay={300} position="bottom-start">
        <Text size="sm" fw={600} truncate className="name">{r.service}</Text>
      </Tooltip>
      <Status r={r} now={now} />
      <Port r={r} />
      <Text size="sm" c="dimmed">{p && isRunning(p.status) ? ago(p.startedAt, now) : ''}</Text>
      <Actions r={r} workspace={workspace} onLogs={onLogs} />
    </div>
  )
}

/** A dev process of the checkout started by hand, not one of its services. */
export function HandLine({ z }: { z: Zombie }) {
  return (
    <div className="line" data-target={targetKey({ workspace: z.checkout })}>
      <Dot color="orange" />
      <Tooltip label={<Text size="xs" ff="monospace">{z.name} · PID {z.pid}<br />{z.cmd}</Text>} multiline maw={640} openDelay={300} position="bottom-start">
        <Text size="sm" fw={600} truncate className="name">{processLabel(z)}</Text>
      </Tooltip>
      <div><External orphan={z.orphan} /></div>
      <Group gap={8}>{z.ports.length ? z.ports.map((port) => <Anchor key={port} href={`http://localhost:${port}`} target="_blank" rel="noopener" size="sm" ff="monospace">:{port}</Anchor>) : <Text size="sm" c="dimmed">—</Text>}</Group>
      <span />
      <div className="actions">
        <Slot><KillButton pid={z.pid} name={z.name} checkout={z.checkout} /></Slot>
        <Slot /><Slot /><Slot />
      </div>
    </div>
  )
}
