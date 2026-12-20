// The daemon as both sides see it: the CLI (its `daemon <verb>`, start, restart when stale, its API) and the daemon's
// main (health, shutdown, ready, tray), from one config of the shared daemon module. Its log: ~/.cache/porlocal.

import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineDaemon } from './my-stack/daemon/daemon.mjs'
import { createLogger } from './log.js'

/** The build this code runs from (`dist`): what the daemon reports, and what a rebuild changes. */
const DIST = dirname(fileURLToPath(import.meta.url))
const ROOT = join(DIST, '..')
const VERSION: string = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf-8')).version
// Its state, logs and hosts request; a dev instance (another checkout, PORLOCAL_DEV=1) keeps its own under dev/<branch>.
const BASE_HOME = process.env.PORLOCAL_HOME ?? join(homedir(), '.porlocal')
const log = createLogger('daemon')

export const daemon = defineDaemon({
  name: 'porlocal',
  title: 'Porlocal',
  version: VERSION,
  port: () => Number(process.env.PORLOCAL_PORT ?? 4780),
  run: { args: [join(DIST, 'daemon', 'main.js')] },
  // At login: `daemon start` (the daemon starts its tray).
  start: { args: [join(DIST, 'cli.js'), 'daemon', 'start'] },
  home: (dev) => (dev ? dev.dir(BASE_HOME) : BASE_HOME),
  buildFiles: [DIST],
  // `daemon dev`: tsc rebuilds dist on every change, the dev instance restarts on each rebuild (the dashboard: `pnpm build`).
  devBuild: { args: [join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc'), '-p', 'tsconfig.json', '--watch', '--preserveWatchOutput'], cwd: ROOT },
  // A process scan blocks the daemon for seconds: wait that long for its health before calling it busy.
  healthTimeoutMs: 10_000,
  // Its start rewrites every known checkout's .env.local and asks the hosts helper: well over the default 5 s, so a
  // restart after `pnpm build` reported a failure while the daemon came up fine.
  timeoutMs: 30_000,
  log: (line) => log.info(line),
})
