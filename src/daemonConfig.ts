// The daemon as both sides see it: the CLI (its `daemon <verb>`, start, restart when stale, its API) and the daemon's
// main (health, shutdown, ready, tray), from one config of the shared daemon module. Its log: ~/.cache/porlocal.

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineDaemon } from './my-stack/daemon/daemon.mjs'
import { createLogger } from './log.js'
import { DAEMON_PORT, HOME } from './paths.js'

/** The build this code runs from (`dist`): what the daemon reports, and what a rebuild changes. */
const DIST = dirname(fileURLToPath(import.meta.url))
const VERSION: string = JSON.parse(readFileSync(join(DIST, '..', 'package.json'), 'utf-8')).version
const log = createLogger('daemon')

export const daemon = defineDaemon({
  name: 'porlocal',
  version: VERSION,
  port: DAEMON_PORT,
  run: { args: [join(DIST, 'daemon', 'main.js')] },
  // At login: `daemon start` (the daemon starts its tray).
  start: { args: [join(DIST, 'cli.js'), 'daemon', 'start'] },
  home: HOME,
  buildFiles: [DIST],
  // A process scan blocks the daemon for seconds: wait that long for its health before calling it busy.
  healthTimeoutMs: 10_000,
  log: (line) => log.info(line),
})
