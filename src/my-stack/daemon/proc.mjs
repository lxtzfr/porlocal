// FILE GENERATED - DO NOT EDIT: copied from my-stack (daemon) by `my-stack update`; edit it in the my-stack repo.
import { spawn } from 'node:child_process'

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

/**
 * Opens an http(s) `url` in the default browser; anything else throws (a tray click id is data from another process).
 * Windows: rundll32, not `cmd /c start`, which would parse `&` in the URL.
 * @param {string} url
 * @param {NodeJS.Platform} [platform]
 */
export function openUrl(url, platform = process.platform) {
  if (!/^https?:\/\/[^\s"]+$/.test(url)) throw new Error(`not an http(s) URL: ${url}`)
  /** @type {[string, string[]]} */
  const [file, args] =
    platform === 'win32' ? ['rundll32.exe', ['url.dll,FileProtocolHandler', url]] : platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]]
  spawnHidden(file, args, { detached: true, stdio: 'ignore' }).on('error', () => {}).unref()
}
