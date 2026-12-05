// The daemon: one per machine, started by the CLI on demand (detached), state in ~/.porlocal. A dev instance (another
// checkout, `porlocal daemon dev`) runs beside it with its own state; what only one may own stays with the installed
// one: the proxy on :80 and the hosts file (local names), adb reverse.

import type { StateResponse } from '../api.js'
import { daemon } from '../daemonConfig.js'
import { createLogger } from '../log.js'
import { openUrl } from '../my-stack/daemon/proc.mjs'
import { traySupported } from '../my-stack/daemon/tray.mjs'
import { ANCHOR, COLORS, serviceUrlOf, trayView } from '../tray/view.js'
import { Adb } from './adb.js'
import { linkClaudeSkill } from './claudeSkill.js'
import { LocalNames } from './localNames.js'
import { seedProjects } from './projects.js'
import { startServer } from './server.js'
import { Supervisor } from './supervisor.js'

const log = createLogger('daemon')
await daemon.prepare()
if (daemon.dev) log.info(`dev instance: state in ${daemon.home}; local names (proxy, hosts file) and adb reverse stay with the installed porlocal`)
const sup = new Supervisor(createLogger('supervisor'))
const adb = new Adb(sup.state, (b) => sup.portOf(b.workspace, b.service), () => sup.save(), createLogger('adb'), !daemon.dev)
sup.onPortChange = (workspace, service) => adb.refresh(workspace, service)
seedProjects(sup.state)
const names = new LocalNames(sup, createLogger('names'))

const { server, followState } = startServer(sup, adb, names, log)
server.on('listening', () => {
  // Only once this daemon owns its port: a second one exiting must not have touched port 80 or the env.
  if (!daemon.dev) names.start()
  // A dev instance's checkout is a worktree: linking it would point every session at a folder soon gone.
  if (!daemon.dev) linkClaudeSkill(log)
  // Announced in the registry, stopped by /api/shutdown, signals and the tray, uncaught errors logged; its tray icon.
  // Launched processes outlive the daemon on purpose (re-adopted on its next start): stopping it is not stopping them.
  daemon.ready({
    onStop: () => {
      log.info('launched processes keep running')
      adb.stop()
      names.close()
      server.close()
    },
    tray: {
      glyph: ANCHOR,
      colors: COLORS,
      // Its name while the proxy serves it (http://porlocal.localhost), else the daemon's own address.
      page: () => names.status().dashboard ?? daemon.url(),
      onClick: (id) => {
        const url = serviceUrlOf(id)
        if (!url) throw new Error(`unknown tray item ${id}`)
        openUrl(url)
      },
    },
  })
  if (!traySupported()) return
  let current: StateResponse | null = null
  followState((state) => {
    const { view, balloons } = trayView(state, current)
    current = state
    daemon.tray.show(view)
    for (const balloon of balloons) daemon.tray.notify(balloon)
  })
})
