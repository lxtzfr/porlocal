// The tray: one per user session, started detached (`porlocal tray`, login autostart). It outlives the daemon on
// purpose: a grey icon says the daemon is down and its menu starts it again. The icon itself is the shared daemon
// module's tray host; this process decides what it shows and what a click does.

import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import type { StateResponse } from '../api.js'
import { ensureDaemon, stopDaemon, streamEvents } from '../client.js'
import { daemon } from '../daemonConfig.js'
import { createLogger } from '../log.js'
import { openUrl } from '../my-stack/daemon/proc.mjs'
import { startTray } from '../my-stack/daemon/tray.mjs'
import { DAEMON_URL, TRAY_PID } from '../paths.js'
import { isAlive } from '../procs.js'
import { ANCHOR, COLORS, trayView, type PorlocalTray } from './view.js'

const log = createLogger('tray')

const other = existsSync(TRAY_PID) ? Number(readFileSync(TRAY_PID, 'utf-8')) : 0
if (other && other !== process.pid && isAlive(other)) {
  log.info(`already running (PID ${other})`)
  process.exit(0)
}

let current: StateResponse | null = null
let quitting = false

function quit(code: number): never {
  quitting = true
  tray.stop()
  rmSync(TRAY_PID, { force: true })
  process.exit(code)
}

const actions: Record<string, () => Promise<unknown> | void> = {
  dashboard: () => openUrl(current?.names.dashboard ?? DAEMON_URL),
  'daemon:start': () => ensureDaemon(),
  'daemon:stop': () => stopDaemon(),
  'daemon:restart': () => daemon.restart(),
  quit: () => quit(0),
}

async function onClick(id: string): Promise<void> {
  // Only an http URL of this machine: the id comes back from the host process.
  const url = /^open:(http:\/\/(?:localhost:\d+|[a-z0-9.-]+\.localhost(?::\d+)?))$/.exec(id)?.[1]
  try {
    if (url) openUrl(url)
    else await actions[id]?.()
  } catch (err) {
    log.error(id, err)
    tray.notify({ title: `porlocal: ${id} failed`, text: (err as Error).message, level: 'error' })
  }
}

const started = startTray({
  name: 'porlocal',
  glyph: ANCHOR,
  colors: COLORS,
  onClick: (id) => void onClick(id),
  // Closed from outside (Explorer restarting, a crash): the tray ends with it, as `porlocal tray` starts a new one.
  onExit: (code) => {
    if (quitting) return
    log.info(`host exited (${code}): tray closed`)
    rmSync(TRAY_PID, { force: true })
    process.exit(0)
  },
  log: (line) => log.info(line),
})
if (!started) {
  log.error(`no tray icon on ${process.platform} yet`)
  process.exit(1)
}
const tray = started
writeFileSync(TRAY_PID, String(process.pid))

function show({ view, balloons }: PorlocalTray): void {
  tray.show(view)
  for (const balloon of balloons) tray.notify(balloon)
}
show(trayView(null, null))

// The daemon pushes its state; a closed or refused stream means it is down: grey, then reconnect.
for (;;) {
  try {
    await streamEvents('/api/events', (event, data) => {
      if (event !== 'state') return
      show(trayView(data, current))
      current = data
    })
  } catch {
    // Refused: the daemon is not running.
  }
  if (current) log.info('daemon unreachable')
  current = null
  show(trayView(null, null))
  await new Promise((r) => setTimeout(r, 2000))
}
