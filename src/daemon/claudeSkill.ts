// porlocal's Claude Code skill (`skills/porlocal/`), linked into ~/.claude/skills by the installed daemon: every
// session on the machine then starts dev servers through porlocal. A link, not a copy: a pull and a rebuild update it.

import { existsSync, lstatSync, mkdirSync, readlinkSync, symlinkSync, unlinkSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Logger } from '../log.js'

/** `dist/daemon/` -> the checkout's `skills/porlocal`. */
export const SKILL_SOURCE = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'skills', 'porlocal')
export const CLAUDE_SKILLS = join(homedir(), '.claude', 'skills')

function linkTarget(path: string): string | null {
  try {
    // Windows junctions read back with a `\\?\` prefix.
    return lstatSync(path).isSymbolicLink() ? resolve(dirname(path), readlinkSync(path).replace(/^\\\\\?\\/, '')) : null
  } catch {
    return null
  }
}

/** Points `<skillsDir>/porlocal` at `source`; a folder of the same name that is not a link is the user's: left alone. */
export function linkClaudeSkill(log: Logger, source = SKILL_SOURCE, skillsDir = CLAUDE_SKILLS): void {
  // No Claude Code on this machine (no ~/.claude): nothing to teach.
  if (!existsSync(dirname(skillsDir)) || !existsSync(join(source, 'SKILL.md'))) return
  const path = join(skillsDir, 'porlocal')
  try {
    const current = linkTarget(path)
    if (current && resolve(current).toLowerCase() === resolve(source).toLowerCase()) return
    if (!current && existsSync(path)) {
      log.warn(`${path} is a folder of its own, not a link: porlocal's skill is not linked`)
      return
    }
    if (current) unlinkSync(path)
    mkdirSync(skillsDir, { recursive: true })
    symlinkSync(source, path, 'junction')
    log.info(`Claude Code skill linked: ${path} -> ${source}`)
  } catch (err) {
    log.warn(`could not link the Claude Code skill at ${path}: ${(err as Error).message}`)
  }
}
