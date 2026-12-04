// FILE GENERATED - DO NOT EDIT: copied from my-stack (daemon) by `my-stack update`; edit it in the my-stack repo.
import { spawn } from 'node:child_process'
import { closeSync, mkdirSync, openSync, renameSync, statSync } from 'node:fs'
import { dirname, isAbsolute } from 'node:path'

/**
 * Every process the kit starts goes through here. A daemon has no console: on Windows, a console program started
 * without windowsHide opens a window of its own that flashes on screen.
 * @param {string} file
 * @param {readonly string[]} args
 * @param {import('node:child_process').SpawnOptions} [options]
 */
export const spawnHidden = (file, args, options = {}) => spawn(file, args, { windowsHide: true, ...options })

/**
 * True while `pid` is a live process (signal 0 only checks; EPERM: alive, another user's).
 * @param {number} pid
 */
export function isAlive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return /** @type {NodeJS.ErrnoException} */ (error).code === 'EPERM'
  }
}

export const LOG_MAX_BYTES = 5_000_000

/**
 * Moves `logFile` to `<name>.old.log` once it passed `LOG_MAX_BYTES` (one previous file kept). Only while no daemon
 * appends to it: Windows refuses to rename an open file.
 * @param {string} logFile
 */
export function rotateLog(logFile) {
  try {
    if (statSync(logFile).size > LOG_MAX_BYTES) renameSync(logFile, logFile.replace(/(\.log)?$/, '.old.log'))
  } catch {} // no log yet, or held open: rotated next time
}

/**
 * Starts the daemon's `run` command detached and hidden (it outlives the shell), stdout and stderr appended to
 * `logFile`; the caller watches it come up.
 * @param {import('./autostart.mjs').RunCommand} run
 * @param {string} logFile
 */
export function spawnDaemon(run, logFile) {
  mkdirSync(dirname(logFile), { recursive: true })
  rotateLog(logFile)
  const out = openSync(logFile, 'a')
  const { command = process.execPath, args, cwd } = run
  const child = spawnHidden(command, args, { cwd, detached: true, stdio: ['ignore', out, out] })
  closeSync(out)
  child.unref()
  return child
}

/**
 * Opens `target` with the program the OS associates with it, detached: an http(s) URL in the browser, or a local
 * file (a log). Anything else throws: a tray click id is data from another process. Windows: rundll32, not
 * `cmd /c start`, which would parse `&` in a URL.
 * @param {string} target
 * @param {NodeJS.Platform} [platform]
 */
function open(target, platform = process.platform) {
  /** @type {[string, string[]]} */
  const [file, args] =
    platform === 'win32' ? ['rundll32.exe', ['url.dll,FileProtocolHandler', target]] : platform === 'darwin' ? ['open', [target]] : ['xdg-open', [target]]
  spawnHidden(file, args, { detached: true, stdio: 'ignore' }).on('error', () => {}).unref()
}

/**
 * Opens an http(s) `url` in the default browser; anything else throws.
 * @param {string} url
 * @param {NodeJS.Platform} [platform]
 */
export function openUrl(url, platform = process.platform) {
  if (!/^https?:\/\/[^\s"]+$/.test(url)) throw new Error(`not an http(s) URL: ${url}`)
  open(url, platform)
}

/**
 * Opens a local file (a log) in its default program.
 * @param {string} file an absolute path
 * @param {NodeJS.Platform} [platform]
 */
export function openFile(file, platform = process.platform) {
  if (!isAbsolute(file)) throw new Error(`not an absolute path: ${file}`)
  open(file, platform)
}
