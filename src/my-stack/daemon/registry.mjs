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
 */

export const porlocalHome = () => process.env.PORLOCAL_HOME ?? join(homedir(), '.porlocal')
export const registryDir = () => join(porlocalHome(), 'daemons')
/** @param {string} name */
export const registryFile = (name) => join(registryDir(), `${name}.json`)

/**
 * Writes `entry` to the registry; returns its file, or null without porlocal.
 * @param {DaemonEntry} entry
 */
export function announce(entry) {
  if (!existsSync(porlocalHome())) return null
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
  for (const name of readdirSync(registryDir())) {
    if (!name.endsWith('.json')) continue
    try {
      const entry = /** @type {DaemonEntry} */ (JSON.parse(readFileSync(join(registryDir(), name), 'utf-8')))
      if (isAlive(entry.pid)) entries.push(entry)
    } catch {}
  }
  return entries
}
