// The daemon: one per machine, started by the CLI on demand (detached), state in ~/.porlocal.

import { ensureTray } from '../client.js'
import { daemon } from '../daemonConfig.js'
import { createLogger } from '../log.js'
import { traySupported } from '../my-stack/daemon/tray.mjs'
import { Adb } from './adb.js'
import { LocalNames } from './localNames.js'
import { seedProjects } from './projects.js'
import { startServer } from './server.js'
import { Supervisor } from './supervisor.js'

const log = createLogger('daemon')
const sup = new Supervisor(createLogger('supervisor'))
const adb = new Adb(sup.state, (b) => sup.portOf(b.workspace, b.service), () => sup.save(), createLogger('adb'))
sup.onPortChange = (workspace, service) => adb.refresh(workspace, service)
seedProjects(sup.state)
const names = new LocalNames(sup, createLogger('names'))

const server = startServer(sup, adb, names, log)
// Whoever starts the daemon (CLI, tray menu, login) gets the tray too; it is a no-op when one already runs.
server.on('listening', () => {
  // Only once this daemon owns its port: a second one exiting must not have touched port 80 or the env.
  names.start()
  // Announced in the registry, stopped by /api/shutdown and signals, uncaught errors logged. Launched processes
  // outlive the daemon on purpose (re-adopted on its next start): stopping it is not stopping them.
  daemon.ready({
    onStop: () => {
      log.info('launched processes keep running')
      adb.stop()
      names.close()
      server.close()
    },
  })
  if (!traySupported()) return
  ensureTray()
    .then((pid) => log.info(`tray running (PID ${pid})`))
    .catch((err) => log.error('tray did not start', err))
})
server.on('error', (err: NodeJS.ErrnoException) => {
  log.error(err.code === 'EADDRINUSE' ? 'another daemon already listens on this port' : 'server error', err)
  process.exit(1)
})
