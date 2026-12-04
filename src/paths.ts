import { join } from 'node:path'
import { daemon } from './daemonConfig.js'

/** ~/.porlocal (PORLOCAL_HOME); a dev instance's own under it (dev/<branch>): its state and services never mix. */
export const HOME = daemon.home as string
export const STATE_FILE = join(HOME, 'state.json')
export const LOGS_DIR = join(HOME, 'logs')
/** The reverse proxy serving the local host names; another one for a test daemon (its URLs then carry it). */
export const PROXY_PORT = Number(process.env.PORLOCAL_PROXY_PORT ?? 80)
/** The names the daemon asks the hosts helper to write: the installed task reads this file (its path baked in). */
export const HOSTS_REQUEST = join(HOME, 'hosts-request.txt')
// Undeclared services (`porlocal run x -- <cmd>`) and fallbacks when a declared port is taken: away from the
// 3000-3999 ranges projects declare.
export const DYNAMIC_RANGE = { from: 4100, to: 4999 }
