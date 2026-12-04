// FILE GENERATED - DO NOT EDIT: copied from my-stack (daemon) by `my-stack update`; edit it in the my-stack repo.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

// Starting a daemon at login, without admin rights: a Startup-folder script on Windows (`schtasks /sc onlogon` needs
// an elevated shell), a LaunchAgent on macOS, a systemd user service on Linux.

/**
 * @typedef {object} RunCommand
 * @property {string} [command] the program; default: this Node (`process.execPath`)
 * @property {string[]} args
 * @property {string} [cwd]
 */

/**
 * @typedef {object} AutostartSpec
 * @property {string} name
 * @property {RunCommand} run the daemon in the foreground
 * @property {RunCommand} [start] starts it detached and returns (a CLI's `daemon start`): preferred on Windows
 * @property {string} logFile
 * @property {string} [label] macOS LaunchAgent label; default `my-stack.<name>`
 */

/**
 * @typedef {object} AutostartOptions
 * @property {NodeJS.Platform} [platform]
 * @property {string} [userHome] tests: another home
 * @property {string} [appData] tests: another %APPDATA%
 */

/**
 * The login item's file for this OS, and its content.
 * @param {AutostartSpec} spec
 * @param {AutostartOptions} [options]
 */
export function autostartEntry(spec, { platform = process.platform, userHome = homedir(), appData = process.env.APPDATA } = {}) {
  const line = (/** @type {RunCommand} */ c) => [c.command ?? process.execPath, ...c.args]
  if (platform === 'win32') {
    if (!appData) throw new Error('APPDATA is not set')
    const q = (/** @type {string} */ s) => `""${s}""`
    const cwd = (spec.start ?? spec.run).cwd
    // Window style 0: no console at login. Without a start command, `run` goes through cmd.exe for its output to reach
    // the log, as a detached start would do it (/s: cmd strips the outer quotes only).
    const command = spec.start
      ? line(spec.start).map(q).join(' ')
      : `cmd.exe /d /s /c ""${line(spec.run).map(q).join(' ')} >> ${q(spec.logFile)} 2>&1""`
    return {
      file: join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', `${spec.name}-daemon.vbs`),
      content: `Set shell = CreateObject("WScript.Shell")\r\n${cwd ? `shell.CurrentDirectory = "${cwd}"\r\n` : ''}shell.Run "${command}", 0, False\r\n`,
    }
  }
  if (platform === 'darwin') {
    const xml = (/** @type {string} */ s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    const label = spec.label ?? `my-stack.${spec.name}`
    return {
      file: join(userHome, 'Library', 'LaunchAgents', `${label}.plist`),
      content: `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${xml(label)}</string>
  <key>ProgramArguments</key>
  <array>${line(spec.run).map((a) => `<string>${xml(a)}</string>`).join('')}</array>
${spec.run.cwd ? `  <key>WorkingDirectory</key><string>${xml(spec.run.cwd)}</string>\n` : ''}  <key>StandardOutPath</key><string>${xml(spec.logFile)}</string>
  <key>StandardErrorPath</key><string>${xml(spec.logFile)}</string>
  <key>RunAtLoad</key><true/>
</dict>
</plist>
`,
    }
  }
  return {
    file: join(userHome, '.config', 'systemd', 'user', `${spec.name}.service`),
    content: `[Unit]
Description=${spec.name} daemon

[Service]
ExecStart=${line(spec.run).map((a) => `"${a}"`).join(' ')}
${spec.run.cwd ? `WorkingDirectory=${spec.run.cwd}\n` : ''}StandardOutput=append:${spec.logFile}
StandardError=append:${spec.logFile}
Restart=on-failure

[Install]
WantedBy=default.target
`,
  }
}

/**
 * @param {AutostartSpec} spec
 * @param {AutostartOptions} [options]
 */
export const autostartEnabled = (spec, options) => existsSync(autostartEntry(spec, options).file)

/**
 * Whether the login item holds exactly what `enableAutostart` writes now: false for none, or one of an older format
 * or command (`autostart on` rewrites it).
 * @param {AutostartSpec} spec
 * @param {AutostartOptions} [options]
 */
export function autostartCurrent(spec, options) {
  const { file, content } = autostartEntry(spec, options)
  try {
    return readFileSync(file, 'utf-8') === content
  } catch {
    return false
  }
}

/**
 * Writes the login item (systemd: also enables it); returns its file.
 * @param {AutostartSpec} spec
 * @param {AutostartOptions} [options]
 */
export function enableAutostart(spec, options = {}) {
  const { file, content } = autostartEntry(spec, options)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, content, 'utf-8')
  if ((options.platform ?? process.platform) === 'linux') systemctl('enable', `${spec.name}.service`)
  return file
}

/**
 * Removes the login item; returns its file.
 * @param {AutostartSpec} spec
 * @param {AutostartOptions} [options]
 */
export function disableAutostart(spec, options = {}) {
  const { file } = autostartEntry(spec, options)
  if ((options.platform ?? process.platform) === 'linux') systemctl('disable', `${spec.name}.service`)
  rmSync(file, { force: true })
  return file
}

/** @param {string[]} args */
function systemctl(...args) {
  try {
    execFileSync('systemctl', ['--user', ...args], { stdio: 'ignore', windowsHide: true })
  } catch {} // no systemd: the file is there for when it is
}
