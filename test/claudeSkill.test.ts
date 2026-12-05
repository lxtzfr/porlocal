import { existsSync, lstatSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { linkClaudeSkill } from '../src/daemon/claudeSkill.js'

const silent = { info: () => {}, warn: () => {}, error: () => {} }

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'porlocal-skill-'))
  const source = join(root, 'skills', 'porlocal')
  mkdirSync(source, { recursive: true })
  writeFileSync(join(source, 'SKILL.md'), '---\nname: porlocal\n---\n')
  mkdirSync(join(root, '.claude'))
  return { root, source, skills: join(root, '.claude', 'skills') }
}

describe('linkClaudeSkill', () => {
  it('links the skill once, and again when it points elsewhere', () => {
    const { source, skills } = setup()
    linkClaudeSkill(silent, source, skills)
    expect(lstatSync(join(skills, 'porlocal')).isSymbolicLink()).toBe(true)
    expect(existsSync(join(skills, 'porlocal', 'SKILL.md'))).toBe(true)
    const other = setup()
    linkClaudeSkill(silent, other.source, skills)
    expect(existsSync(join(skills, 'porlocal', 'SKILL.md'))).toBe(true)
  })

  it('leaves a folder of the same name alone, and does nothing without ~/.claude', () => {
    const { source, skills, root } = setup()
    mkdirSync(join(skills, 'porlocal'), { recursive: true })
    linkClaudeSkill(silent, source, skills)
    expect(lstatSync(join(skills, 'porlocal')).isSymbolicLink()).toBe(false)
    const none = join(root, 'nowhere', 'skills')
    linkClaudeSkill(silent, source, none)
    expect(existsSync(none)).toBe(false)
  })
})
