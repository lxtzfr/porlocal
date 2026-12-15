// FILE GENERATED - DO NOT EDIT: copied from my-stack (daemon) by `my-stack update`; edit it in the my-stack repo.
import { openFile, openUrl } from './proc.mjs'
import { startTray } from './tray.mjs'

// A daemon's tray icon, owned by the daemon process: started by `ready`, stopped with it. The kit gives every
// daemon the same base menu (Open when it serves a page, Open log, Restart, Stop); the daemon adds its own state,
// status line and items with `show`.

/**
 * @typedef {object} DaemonTrayOptions
 * @property {string[]} glyph SVG path data in a 24-unit box: a Tabler outline icon's paths (see `TrayOptions`)
 * @property {Record<string, [string, string]>} [colors] gradient per state, over the defaults (set `idle`)
 * @property {number} [stroke]
 * @property {boolean | (() => string)} [page] it serves a page: `Open <name>` (bold, the icon's left click) opens it;
 *   a function gives its URL (a local name), default the daemon's own
 * @property {(id: string) => unknown} [onClick] the daemon's own items; a throw or rejection is logged and shown
 */

/**
 * What the daemon shows: its state, status line and own items, between the kit's `Open` and its base items.
 * @typedef {object} DaemonTrayView
 * @property {string} [state]
 * @property {string} [status] the greyed first line; also the tooltip's, after the name
 * @property {string} [tooltip] default `<name>: <status>`
 * @property {import('./tray.mjs').TrayItem[]} [items]
 * @property {string} [defaultId] default: `daemon:open` when it serves a page
 */

/** A dev instance's icon carries a dot of this colour (bright on every state's gradient). */
export const DEV_BADGE = '#fcc419'

export const BASE_IDS ={ open: 'daemon:open', log: 'daemon:log', restart: 'daemon:restart', stop: 'daemon:stop' }

/**
 * The full tray view for the daemon's own `view`: the kit's base menu around its items.
 * @param {{ name: string, page: boolean }} daemon
 * @param {DaemonTrayView} view
 * @returns {import('./tray.mjs').TrayView}
 */
export function daemonTrayView({ name, page }, { state, status, tooltip, items = [], defaultId }) {
  const fallback = defaultId ?? (page ? BASE_IDS.open : undefined)
  /** @type {import('./tray.mjs').TrayItem[]} */
  const head = page ? [{ id: BASE_IDS.open, label: `Open ${name}`, bold: fallback === BASE_IDS.open }] : []
  const own = [...head, ...items]
  return {
    state,
    status,
    tooltip: tooltip ?? (status ? `${name}: ${status}` : name),
    items: [
      ...own,
      ...(own.length && own.at(-1) !== '-' ? /** @type {const} */ (['-']) : []),
      { id: BASE_IDS.log, label: 'Open log' },
      { id: BASE_IDS.restart, label: 'Restart' },
      { id: BASE_IDS.stop, label: 'Stop' },
    ],
    defaultId: fallback,
  }
}

/**
 * The daemon's tray: `show` and `notify` work before it starts and where there is no tray host (they do nothing
 * visible); `start` and `stop` are the daemon's (`ready` and its stop).
 * @param {object} daemon
 * @param {string} daemon.name
 * @param {string} daemon.title what the tray shows
 * @param {() => string} daemon.url
 * @param {string} daemon.logFile
 * @param {boolean} [daemon.dev] a dev instance: its icon is marked (`DEV_BADGE`)
 * @param {(line: string) => void} daemon.log
 * @param {() => void} daemon.restart
 * @param {() => void} daemon.stop
 */
export function createDaemonTray(daemon) {
  /** @type {import('./tray.mjs').Tray | null} */
  let host = null
  /** @type {DaemonTrayOptions | null} */
  let options = null
  /** @type {DaemonTrayView} */
  let view = {}
  let stopped = false
  /** @type {number[]} */
  let exits = []

  const full = () => daemonTrayView({ name: daemon.title, page: !!options?.page }, view)
  /** @param {string} id */
  async function click(id) {
    const page = options?.page
    try {
      if (id === BASE_IDS.open && page) openUrl(typeof page === 'function' ? page() : daemon.url())
      else if (id === BASE_IDS.log) openFile(daemon.logFile)
      else if (id === BASE_IDS.restart) daemon.restart()
      else if (id === BASE_IDS.stop) daemon.stop()
      else await options?.onClick?.(id)
    } catch (error) {
      daemon.log(`tray: ${id} failed: ${/** @type {Error} */ (error).stack ?? error}`)
      host?.notify({ title: `${daemon.title}: ${id} failed`, text: String(/** @type {Error} */ (error).message ?? error), level: 'error' })
    }
  }

  function open() {
    if (!options) return
    host = startTray({
      name: daemon.title,
      glyph: options.glyph,
      colors: options.colors,
      stroke: options.stroke,
      badge: daemon.dev ? DEV_BADGE : undefined,
      onClick: (id) => void click(id),
      // Closed from outside (Explorer restarting, a crash): a new icon, unless it keeps dying.
      onExit: () => {
        if (stopped) return
        host = null
        exits = [...exits.filter((at) => Date.now() - at < 60_000), Date.now()]
        if (exits.length > 3) return daemon.log('tray host keeps exiting: no tray until the daemon restarts')
        setTimeout(() => stopped || open(), 3000).unref()
      },
      log: daemon.log,
    })
    host?.show(full())
  }

  return {
    /** Starts the icon (once): what `ready` does with its `tray` option. @param {DaemonTrayOptions} trayOptions */
    start(trayOptions) {
      if (options) return
      options = trayOptions
      open()
    },
    /** The daemon's state, status and own items; the same view twice is sent once. @param {DaemonTrayView} next */
    show(next) {
      view = next
      host?.show(full())
    },
    /** A balloon. @param {import('./tray.mjs').TrayNotice} notice */
    notify(notice) {
      host?.notify(notice)
    },
    stop() {
      stopped = true
      host?.stop()
      host = null
    },
  }
}
