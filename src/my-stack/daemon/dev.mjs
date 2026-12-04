// FILE GENERATED - DO NOT EDIT: copied from my-stack (daemon) by `my-stack update`; edit it in the my-stack repo.
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { readEntry } from './registry.mjs'

// A dev instance runs beside the installed daemon: started from another checkout than the installed one (or with
// `<NAME>_DEV=1`), it takes the name `<name>@<branch>`, its own port, log and data folders, never autostarts, and the
// daemon reads `daemon.dev` to keep its outward effects off. The installed one is the last non-dev daemon that ran:
// its `codeDir` is recorded in `<log dir>/installed.json`, else read from its live porlocal registry entry.

/**
 * @typedef {object} DevInstance
 * @property {string} of the installed daemon's name
 * @property {string} name `<of>@<suffix>`
 * @property {string} suffix the checkout's branch, else its folder (`[a-z0-9-]`)
 * @property {string | null} installed the installed daemon's code folder, when known
 * @property {(base: string) => string} dir this instance's own folder under `base`: `<base>/dev/<suffix>`
 */

/** `brain` -> `BRAIN_<suffix>`, `pc-monitor` -> `PC_MONITOR_<suffix>`. @param {string} name @param {string} suffix */
export const envName = (name, suffix) => `${name.toUpperCase().replaceAll('-', '_')}_${suffix}`

/** @param {string} a @param {string} b */
export const samePath = (a, b) =>
  process.platform === 'win32' ? resolve(a).toLowerCase() === resolve(b).toLowerCase() : resolve(a) === resolve(b)

/** @param {string} text */
const slug = (text) => text.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)

/**
 * The git checkout holding `dir` (walking up to a `.git` folder or a worktree's `.git` file) and its branch: files
 * read, no git spawned. Null outside a checkout.
 * @param {string} dir
 * @returns {{ root: string, branch: string | null } | null}
 */
export function checkoutOf(dir) {
  for (let at = resolve(dir); ; at = dirname(at)) {
    const dotGit = join(at, '.git')
    if (existsSync(dotGit)) {
      let gitDir = dotGit
      try {
        if (!statSync(dotGit).isDirectory()) {
          const target = /^gitdir:\s*(.+)$/m.exec(readFileSync(dotGit, 'utf-8'))?.[1].trim()
          if (target) gitDir = isAbsolute(target) ? target : resolve(at, target)
        }
        const head = readFileSync(join(gitDir, 'HEAD'), 'utf-8')
        return { root: at, branch: /^ref: refs\/heads\/(.+)$/m.exec(head)?.[1].trim() ?? null }
      } catch {
        return { root: at, branch: null }
      }
    }
    if (dirname(at) === at) return null
  }
}

/** The dev instance's suffix for code in `codeDir`: its checkout's branch, else the checkout's folder. @param {string} codeDir */
export function devSuffix(codeDir) {
  const checkout = checkoutOf(codeDir)
  return slug(checkout?.branch ?? '') || slug(basename(checkout?.root ?? codeDir)) || 'dev'
}

/** @param {string} file */
const readJson = (file) => {
  try {
    return JSON.parse(readFileSync(file, 'utf-8'))
  } catch {
    return null
  }
}

/**
 * Records `codeDir` as the installed daemon's (`<log dir>/installed.json`): every non-dev daemon does at start.
 * @param {string} file
 * @param {string} codeDir
 */
export function writeInstalled(file, codeDir) {
  if (readJson(file)?.codeDir === codeDir) return
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify({ codeDir, at: new Date().toISOString() }, null, 2)}\n`, 'utf-8')
}

/**
 * Where the installed daemon's code is: the record, else its live registry entry; `gone` when the folder named there
 * no longer exists (a worktree removed after a trial `restart` there).
 * @param {string} name
 * @param {string} recordFile
 * @returns {{ codeDir: string | null, gone: string | null }}
 */
export function installedCode(name, recordFile) {
  const candidates = [readJson(recordFile)?.codeDir, readEntry(name)?.codeDir].filter((d) => typeof d === 'string')
  const gone = candidates.find((d) => !existsSync(d)) ?? null
  return { codeDir: candidates.find((d) => existsSync(d)) ?? null, gone }
}

/**
 * The dev instance this code runs as, or null for the installed one: `<NAME>_DEV=1` forces it, `0` forbids it,
 * otherwise code in another folder than the installed daemon's is a dev instance.
 * @param {object} options
 * @param {string} options.name
 * @param {string | null} options.codeDir
 * @param {string} options.recordFile
 * @param {NodeJS.ProcessEnv} [options.env]
 * @returns {DevInstance | null}
 */
export function devInstance({ name, codeDir, recordFile, env = process.env }) {
  const forced = env[envName(name, 'DEV')]
  if (forced === '0') return null
  const { codeDir: installed } = installedCode(name, recordFile)
  const dev = forced === '1' || (!!installed && !!codeDir && !samePath(installed, codeDir))
  if (!dev) return null
  const suffix = devSuffix(codeDir ?? process.cwd())
  return { of: name, name: `${name}@${suffix}`, suffix, installed, dir: (base) => join(base, 'dev', suffix) }
}

/** Whether nothing listens on 127.0.0.1:`port`. @param {number} port @returns {Promise<boolean>} */
export function portFree(port) {
  return new Promise((done) => {
    const server = createServer()
    server.once('error', () => done(false))
    server.listen(port, '127.0.0.1', () => server.close(() => done(true)))
  })
}

/** A port nothing listens on, from the OS. @returns {Promise<number>} */
function freePort() {
  return new Promise((done, fail) => {
    const server = createServer()
    server.once('error', fail)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      server.close(() => done(typeof address === 'object' && address ? address.port : 0))
    })
  })
}

/**
 * A port leased by porlocal for `service` in the checkout at `cwd` (stable for that checkout), or null when porlocal
 * does not run or refuses.
 * @param {string} cwd
 * @param {string} service
 * @returns {Promise<number | null>}
 */
async function leasePort(cwd, service) {
  const porlocal = readEntry('porlocal')
  if (!porlocal) return null
  try {
    const res = await fetch(`${porlocal.url}/api/lease`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ cwd, service, newPort: true }),
      signal: AbortSignal.timeout(5000),
    })
    const body = res.ok ? await res.json() : null
    return Number.isInteger(body?.port) ? body.port : null
  } catch {
    return null
  }
}

/**
 * The dev instance's port: the one it was given (`<NAME>_DEV_PORT`, set for its process and the CLI's children),
 * else the one it last used (`<dev dir>/instance.json`) while free or still its own, else a porlocal lease, else a
 * free port. Remembered in both places.
 * @param {object} options
 * @param {DevInstance} options.dev
 * @param {string} options.stateFile `<dev dir>/instance.json`
 * @param {string | null} options.codeDir
 * @param {(port: number) => Promise<boolean>} options.ours whether the dev instance answers there (or is busy)
 * @returns {Promise<{ port: number, source: string }>}
 */
export async function resolveDevPort({ dev, stateFile, codeDir, ours }) {
  const key = envName(dev.of, 'DEV_PORT')
  const given = Number(process.env[key])
  if (given > 0) return { port: given, source: key }
  const remember = (/** @type {number} */ port, /** @type {string} */ source) => {
    process.env[key] = String(port)
    mkdirSync(dirname(stateFile), { recursive: true })
    writeFileSync(stateFile, `${JSON.stringify({ port }, null, 2)}\n`, 'utf-8')
    return { port, source }
  }
  const last = Number(readJson(stateFile)?.port)
  if (last > 0 && ((await portFree(last)) || (await ours(last)))) return remember(last, 'last used')
  const leased = await leasePort(checkoutOf(codeDir ?? process.cwd())?.root ?? codeDir ?? process.cwd(), `${dev.of}-daemon`)
  if (leased) return remember(leased, 'porlocal lease')
  return remember(await freePort(), 'free port')
}
