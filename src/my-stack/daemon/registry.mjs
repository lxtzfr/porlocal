// FILE GENERATED - DO NOT EDIT: copied from my-stack (daemon) by `my-stack update`; edit it in the my-stack repo.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { isAlive } from './proc.mjs'

// porlocal (github.com/lxtzfr/porlocal) knows the local daemons from one file each in <porlocal home>/daemons/: their
// ports are theirs, not conflicts. Written only where porlocal is installed (its home exists), never creating it.

/**
 * @typedef {object} DaemonEntry
 * @property {string} name
 * @property {number} port
 * @property {number} pid
 * @property {string} url `http://127.0.0.1:<port>`
 * @property {string} version
 * @property {string} buildId
 * @property {string | null} home
 * @property {string} startedAt ISO date
 * @property {string} logFile
 * @property {string} health GET: the daemon's health (`DaemonHealth`)
 * @property {string} shutdown POST with a JSON body: stops it
 * @property {string | null} [codeDir] where its code runs from
 * @property {boolean} [dev] a dev instance (`<name>@<branch>`) beside the installed daemon
 */

export const porlocalHome = () => process.env.PORLOCAL_HOME ?? join(homedir(), '.porlocal')
export const registryDir = () => join(porlocalHome(), 'daemons')
/** @param {string} name */
export const registryFile = (name) => join(registryDir(), `${name}.json`)

/**
 * `name`'s entry when its process is alive, else null (none, unreadable, or left by a crash).
 * @param {string} name
 * @returns {DaemonEntry | null}
 */
export function readEntry(name) {
  try {
    const entry = /** @type {DaemonEntry} */ (JSON.parse(readFileSync(registryFile(name), 'utf-8')))
    return isAlive(entry.pid) ? entry : null
  } catch {
    return null
  }
}

/**
 * The live entry of another `name` daemon than `pid` (a test instance next to the machine's), or null.
 * @param {string} name
 * @param {number} pid
 */
function otherLive(name, pid) {
  const entry = readEntry(name)
  return entry && entry.pid !== pid ? entry : null
}

/**
 * Writes `entry` to the registry; returns its file, or null without porlocal, or when another live daemon of this
 * name holds the entry (a second instance on its own port never takes the machine's over).
 * @param {DaemonEntry} entry
 */
export function announce(entry) {
  if (!existsSync(porlocalHome()) || otherLive(entry.name, entry.pid)) return null
  const file = registryFile(entry.name)
  mkdirSync(registryDir(), { recursive: true })
  // Written then renamed: porlocal may read the folder at any moment, never a half-written file.
  const tmp = `${file}.${process.pid}.tmp`
  writeFileSync(tmp, `${JSON.stringify(entry, null, 2)}\n`, 'utf-8')
  renameSync(tmp, file)
  return file
}

/**
 * Removes `name`'s entry when it is still the one `pid` wrote (a newer daemon may have replaced it).
 * @param {string} name
 * @param {number} pid
 */
export function withdraw(name, pid) {
  const file = registryFile(name)
  try {
    if (JSON.parse(readFileSync(file, 'utf-8')).pid === pid) rmSync(file, { force: true })
  } catch {} // no porlocal, no entry, or an unreadable one: nothing of ours to remove
}

/** The registered daemons whose process is alive (an entry left by a crash is skipped). */
export function listDaemons() {
  if (!existsSync(registryDir())) return []
  /** @type {DaemonEntry[]} */
  const entries = []
  for (const file of readdirSync(registryDir())) {
    const entry = file.endsWith('.json') ? readEntry(file.slice(0, -'.json'.length)) : null
    if (entry) entries.push(entry)
  }
  return entries
}
