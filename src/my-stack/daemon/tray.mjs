// FILE GENERATED - DO NOT EDIT: copied from my-stack (daemon) by `my-stack update`; edit it in the my-stack repo.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, renameSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { pathFigures } from './svgPath.mjs'
import { TRAY_HOST_PS1 } from './trayHost.mjs'

// One tray host for every local daemon: each daemon's Node process drives its own icon (its glyph and colours) and
// decides what a click does; the host only displays.

/**
 * A menu entry: `id` comes back to `onClick` when it is clicked. `'-'` is a separator.
 * @typedef {{ id: string, label: string, enabled?: boolean, checked?: boolean, bold?: boolean } | '-'} TrayItem
 */

/**
 * @typedef {object} TrayView
 * @property {string} [state] a key of `colors`: `idle` (default), `busy`, `error`, `off`, or one of the daemon's own
 * @property {string} tooltip cut to 63 characters (Windows' limit)
 * @property {string} [status] a greyed first menu line (cut to 120), followed by a separator
 * @property {TrayItem[]} [items]
 * @property {string} [defaultId] the id a left click on the icon sends; mark its item `bold`
 */

/**
 * @typedef {object} TrayNotice
 * @property {string} title
 * @property {string} [text]
 * @property {'info' | 'warning' | 'error'} [level] default info
 * @property {string} [id] the id a click on the balloon sends; default: none
 */

/**
 * @typedef {object} TrayOptions
 * @property {string} name the first tooltip, before any view
 * @property {string[]} glyph SVG path data (`d`) in a 24-unit box, stroked in white: a Tabler outline icon's paths
 *   (`circle()` from svgPath.mjs for its `<circle>` elements)
 * @property {Record<string, [string, string]>} [colors] gradient (from, to) per state, over the defaults (`idle` is
 *   the daemon's own colour: set it)
 * @property {number} [stroke] pen width in glyph units; default 2.2 (Tabler's 2, a little bolder at tray size)
 * @property {string} [badge] a dot of this colour in the icon's corner, on every state: a dev instance's mark
 * @property {(id: string) => void} [onClick]
 * @property {(code: number | null) => void} [onExit] the host ended (closed by Windows Explorer restarting, a crash)
 * @property {(line: string) => void} [log] default: console.error
 */

export const TOOLTIP_MAX = 63
export const STATUS_MAX = 120

/** @type {Record<string, [string, string]>} */
export const DEFAULT_COLORS = {
  idle: ['#339af0', '#1864ab'],
  busy: ['#f59f00', '#e8590c'],
  error: ['#fa5252', '#c92a2a'],
  off: ['#8c959f', '#6e7781'],
}

/** @param {NodeJS.Platform} [platform] */
export const traySupported = (platform = process.platform) => platform === 'win32'

/** `text` cut to `max` UTF-16 units (what .NET counts), never inside a surrogate pair. */
const cut = (/** @type {string} */ text, /** @type {number} */ max) => {
  if (text.length <= max) return text
  const head = text.slice(0, max)
  return /[\uD800-\uDBFF]$/.test(head) ? head.slice(0, -1) : head
}

/**
 * The host's `icon` message: every state's gradient and the glyph's figures.
 * @param {TrayOptions} options
 */
export function iconMessage({ name, glyph, colors = {}, stroke = 2.2, badge }) {
  return { type: 'icon', name: cut(name, TOOLTIP_MAX), states: { ...DEFAULT_COLORS, ...colors }, figures: glyph.flatMap(pathFigures), stroke, badge: badge ?? '' }
}

/**
 * The host's `view` message for `view`.
 * @param {TrayView} view
 */
export function viewMessage({ state = 'idle', tooltip, status, items = [], defaultId }) {
  return {
    type: 'view',
    state,
    tooltip: cut(tooltip, TOOLTIP_MAX),
    status: status ? cut(status, STATUS_MAX) : '',
    items: items.map((item) =>
      item === '-' ? { separator: true } : { id: item.id, label: item.label, disabled: item.enabled === false, checked: !!item.checked, bold: !!item.bold },
    ),
    defaultId: defaultId ?? '',
  }
}

/**
 * The host's `notify` message; a balloon needs some text.
 * @param {TrayNotice} notice
 */
export function noticeMessage({ title, text, level = 'info', id }) {
  return { type: 'notify', title: cut(title, 63), text: cut(text || title, 255), level, id: id ?? '' }
}

// Written once per content: the script on disk always matches this code, and several daemons share it.
function hostScript() {
  const file = join(tmpdir(), `my-stack-tray-${createHash('sha1').update(TRAY_HOST_PS1).digest('hex').slice(0, 10)}.ps1`)
  if (!existsSync(file)) {
    const tmp = `${file}.${process.pid}.tmp`
    writeFileSync(tmp, TRAY_HOST_PS1, 'utf-8')
    try {
      renameSync(tmp, file)
    } catch (error) {
      if (!existsSync(file)) throw error // another daemon wrote it first
    }
  }
  return file
}

// spawn itself, not proc.mjs's spawnHidden: its stdio typed as pipes gives non-null streams.
/** @param {string[]} extra */
const startHost = (extra) =>
  spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-STA', '-File', hostScript(), ...extra], {
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  })

/**
 * Starts the daemon's tray icon, a child process fed on stdin; null where there is no host (Windows only for now).
 * Show a view right after: until then the icon is `idle` with `name` as tooltip and no menu.
 * @param {TrayOptions} options
 */
export function startTray(options) {
  if (!traySupported()) return null
  const log = options.log ?? ((/** @type {string} */ line) => console.error(line))
  const child = startHost([])
  let stopped = false
  let last = ''
  child.on('error', (error) => log(`tray: ${error.message}`))
  child.stdin.on('error', () => {}) // the host gone: its exit is logged below
  createInterface({ input: child.stderr }).on('line', (line) => log(`tray host: ${line}`))
  createInterface({ input: child.stdout }).on('line', (line) => {
    const id = /^﻿?click (.+)$/.exec(line.trim())?.[1]
    if (!id) return
    log(`tray click ${id}`)
    options.onClick?.(id)
  })
  child.on('exit', (code) => {
    if (!stopped) log(`tray host exited (code ${code})`)
    options.onExit?.(code)
  })
  const send = (/** @type {object} */ message) => child.stdin.writable && child.stdin.write(`${JSON.stringify(message)}\n`)
  send(iconMessage(options))
  log(`tray started (PID ${child.pid})`)
  return {
    pid: child.pid,
    /** Shows `view`; the same view twice is sent once. @param {TrayView} view */
    show(view) {
      const json = JSON.stringify(viewMessage(view))
      if (json === last) return
      last = json
      child.stdin.writable && child.stdin.write(`${json}\n`)
    },
    /** A balloon (a Windows notification). @param {TrayNotice} notice */
    notify(notice) {
      send(noticeMessage(notice))
    },
    /** Removes the icon: the host ends once its stdin closes. */
    stop() {
      stopped = true
      child.stdin.end()
    },
  }
}

/** @typedef {NonNullable<ReturnType<typeof startTray>>} Tray */

/**
 * Renders every state's icon to `<prefix>-<state>.png` (64 px) without showing a tray: to check a glyph and its
 * colours. Resolves with the files.
 * @param {TrayOptions} options
 * @param {string} prefix
 * @returns {Promise<string[]>}
 */
export function previewTrayIcons(options, prefix) {
  if (!traySupported()) return Promise.reject(new Error('the tray host is Windows-only'))
  const message = iconMessage(options)
  const child = startHost(['-Preview', prefix])
  let errors = ''
  child.stderr.on('data', (chunk) => (errors += chunk))
  child.stdin.end(`${JSON.stringify(message)}\n`)
  return new Promise((resolve, reject) =>
    child.on('exit', (code) =>
      code === 0 && !errors ? resolve(Object.keys(message.states).map((state) => `${prefix}-${state}.png`)) : reject(new Error(`tray preview failed (code ${code}): ${errors.trim()}`)),
    ),
  )
}
