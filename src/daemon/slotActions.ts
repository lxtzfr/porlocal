// Slot actions run the checkout's own `pnpm git-slot` (the version its repo pins), from its main checkout: porlocal
// never moves a branch or merges by itself, and a repo without it gets none (a slot-like folder alone is not enough).

import { execFile } from 'node:child_process'
import { isSlotNumber } from '@lxtzfr/git-slot'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Logger } from '../log.js'
import type { Workspace } from '../workspace.js'
import { UserError } from './supervisor.js'

export const SLOT_COMMANDS = ['free', 'done'] as const
export type SlotCommand = (typeof SLOT_COMMANDS)[number]

const TIMEOUT_MS = 180_000

/** The script running git-slot in `ws`'s repo: `git-slot`, or `wt` in a repo not on git-slot v5 yet; null: none. */
export function slotScript(ws: Pick<Workspace, 'main'>): 'git-slot' | 'wt' | null {
  try {
    const scripts = JSON.parse(readFileSync(join(ws.main, 'package.json'), 'utf-8')).scripts ?? {}
    return (['git-slot', 'wt'] as const).find((name) => typeof scripts[name] === 'string') ?? null
  } catch {
    return null
  }
}

/** Can the slot actions run on `ws`? */
export const hasSlotActions = (ws: Workspace) => isSlotNumber(ws.n) && slotScript(ws) !== null

export function runSlotCommand(ws: Workspace, command: SlotCommand, log: Logger): Promise<{ output: string }> {
  if (!SLOT_COMMANDS.includes(command)) throw new UserError(`unknown slot command "${command}"`)
  if (!isSlotNumber(ws.n)) throw new UserError(`${ws.name} is no slot: nothing to ${command}`)
  const script = slotScript(ws)
  if (!script) throw new UserError(`${ws.repo} has no git-slot script: nothing runs ${command}`)
  // The shell (pnpm is a .cmd on Windows) gets the name unquoted: a slot name is `<repo>-<n>`, keep it that way.
  if (!/^[\w.-]+$/.test(ws.name)) throw new UserError(`unexpected slot name "${ws.name}"`)
  const { INIT_CWD, ...env } = process.env
  log.info(`${ws.name}: pnpm ${script} ${command} ${ws.name} (in ${ws.main})`)
  return new Promise((resolve, reject) => {
    execFile('pnpm', [script, command, ws.name], { cwd: ws.main, env, shell: process.platform === 'win32', windowsHide: true, timeout: TIMEOUT_MS }, (err, stdout, stderr) => {
      const output = `${stdout}${stderr}`.trim()
      if (err) {
        log.warn(`${ws.name}: ${script} ${command} failed: ${output || err.message}`)
        reject(new UserError(output || err.message))
      } else {
        log.info(`${ws.name}: ${script} ${command} ok`)
        resolve({ output })
      }
    })
  })
}
