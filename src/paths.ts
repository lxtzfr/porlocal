import { homedir } from 'node:os'
import { join } from 'node:path'

export const HOME = process.env.PORLOCAL_HOME ?? join(homedir(), '.porlocal')
export const STATE_FILE = join(HOME, 'state.json')
export const LOGS_DIR = join(HOME, 'logs')
export const DAEMON_LOG = join(HOME, 'daemon.log')
export const TRAY_LOG = join(HOME, 'tray.log')
export const TRAY_PID = join(HOME, 'tray.pid')
export const DAEMON_PORT = Number(process.env.PORLOCAL_PORT ?? 4780)
export const DAEMON_URL = `http://127.0.0.1:${DAEMON_PORT}`
/** The reverse proxy serving the local host names; another one for a test daemon (its URLs then carry it). */
export const PROXY_PORT = Number(process.env.PORLOCAL_PROXY_PORT ?? 80)
/** The names the daemon asks the hosts helper to write: the installed task reads this file (its path baked in). */
export const HOSTS_REQUEST = join(HOME, 'hosts-request.txt')
// Undeclared services (`porlocal run x -- <cmd>`) and fallbacks when a declared port is taken: away from the
// 3000-3999 ranges projects declare.
export const DYNAMIC_RANGE = { from: 4100, to: 4999 }
