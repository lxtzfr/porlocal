// The hosts helper, porlocal's side: is it installed for this porlocal home, what the hosts file's block holds, ask it
// to write the names, install / remove it (one UAC prompt). Windows only for now: elsewhere names stay browser-only.

import { execFile, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { HOME, HOSTS_REQUEST } from '../paths.js'
import { ELEVATE_PS1, HOSTS_BEGIN, HOSTS_END, HOSTS_HELPER_PS1, HOSTS_INSTALL_PS1, HOSTS_TASK } from './scripts.js'

// Windows' own tools by full path: under Git Bash, PATH finds GNU whoami first.
const sys32 = (exe: string) => join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', exe)

/** installed: for this porlocal home; other: installed for another one (a test home); missing; unsupported: no helper for this OS. */
export type HelperState = 'installed' | 'missing' | 'other' | 'unsupported'

export const hostsFilePath = () => join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'drivers', 'etc', 'hosts')

/** The names the porlocal block of a hosts file's text maps. */
export function blockNames(text: string): string[] {
  const names: string[] = []
  let inside = false
  for (const line of text.split(/\r?\n/).map((l) => l.trim())) {
    if (line === HOSTS_BEGIN) inside = true
    else if (line === HOSTS_END) inside = false
    else if (inside && !line.startsWith('#')) names.push(...line.split(/\s+/).slice(1))
  }
  return names.sort()
}

export function readBlockNames(file = hostsFilePath()): string[] {
  try {
    return blockNames(readFileSync(file, 'latin1'))
  } catch {
    return []
  }
}

const unescapeXml = (s: string) => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')

export function helperState(request = HOSTS_REQUEST): HelperState {
  if (process.platform !== 'win32') return 'unsupported'
  const r = spawnSync(sys32('schtasks.exe'), ['/query', '/tn', HOSTS_TASK, '/xml'], { encoding: 'utf-8', windowsHide: true })
  if (r.status !== 0) return 'missing'
  const args = unescapeXml(/<Arguments>([^<]*)<\/Arguments>/.exec(r.stdout)?.[1] ?? '')
  return args.toLowerCase().includes(`-request "${request.toLowerCase()}"`) ? 'installed' : 'other'
}

/** Writes the request (whole, never half-read by the task) and runs the task; resolves once it is started. */
export function requestNames(names: string[], request = HOSTS_REQUEST): Promise<void> {
  mkdirSync(HOME, { recursive: true })
  writeFileSync(`${request}.tmp`, names.map((n) => `${n}\n`).join(''))
  renameSync(`${request}.tmp`, request)
  return new Promise((resolve, reject) => {
    execFile(sys32('schtasks.exe'), ['/run', '/tn', HOSTS_TASK], { windowsHide: true }, (err, _out, stderr) => (err ? reject(new Error(stderr.trim() || err.message)) : resolve()))
  })
}

function userSid(): string {
  const out = spawnSync(sys32('whoami.exe'), ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf-8', windowsHide: true }).stdout ?? ''
  const sid = /"(S-1-5-21-[\d-]+)"/.exec(out)?.[1]
  if (!sid) throw new Error(`could not read your user SID (whoami /user: ${out.trim() || 'no output'})`)
  return sid
}

/** Runs the install (or uninstall) script elevated: one UAC prompt. Throws with its error when it fails or is refused. */
export function installHelper(uninstall = false): void {
  if (process.platform !== 'win32') throw new Error(`no hosts helper for ${process.platform} yet: names work in browsers only`)
  const dir = join(HOME, 'hosts-install')
  mkdirSync(dir, { recursive: true })
  const files = { install: join(dir, 'install.ps1'), helper: join(dir, 'hosts-helper.ps1'), elevate: join(dir, 'elevate.ps1'), error: join(dir, 'error.txt') }
  writeFileSync(files.install, HOSTS_INSTALL_PS1)
  writeFileSync(files.helper, HOSTS_HELPER_PS1)
  writeFileSync(files.elevate, ELEVATE_PS1)
  rmSync(files.error, { force: true })
  const env = {
    ...process.env,
    PORLOCAL_INSTALL_SCRIPT: files.install,
    PORLOCAL_ERROR_FILE: files.error,
    ...(uninstall ? { PORLOCAL_UNINSTALL: '1' } : { PORLOCAL_HELPER_SOURCE: files.helper, PORLOCAL_REQUEST: HOSTS_REQUEST, PORLOCAL_USER_SID: userSid() }),
  }
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', files.elevate], { encoding: 'utf-8', env, windowsHide: true })
  const detail = existsSync(files.error) ? readFileSync(files.error, 'utf-8').replace(/^\uFEFF/, '').trim() : (r.stderr ?? '').trim()
  rmSync(dir, { recursive: true, force: true })
  if (r.status !== 0) throw new Error(`hosts helper ${uninstall ? 'uninstall' : 'install'} failed${detail ? `: ${detail}` : ` (exit ${r.status})`}`)
}
