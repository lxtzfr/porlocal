import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { hasSlotActions, runSlotCommand, slotScript, type SlotCommand } from '../src/daemon/slotActions.js'
import type { Workspace } from '../src/workspace.js'

const silent = { info: () => {}, warn: () => {}, error: () => {} }
const repoWith = (scripts: Record<string, string>) => {
  const main = mkdtempSync(join(tmpdir(), 'porlocal-slot-'))
  writeFileSync(join(main, 'package.json'), JSON.stringify({ scripts }))
  return main
}
const withGitSlot = repoWith({ 'git-slot': 'git-slot' })
const withWt = repoWith({ wt: 'wt' })
const without = repoWith({ build: 'tsc' })
const ws = (n: number | null, name: string, main = withGitSlot): Workspace => ({ path: '/x', main, repo: 'r', n, name, links: {}, services: {}, env: {} })

describe('runSlotCommand', () => {
  it('only runs free / done, on a slot of a repo running git-slot, with a plain slot name', () => {
    expect(() => runSlotCommand(ws(2, 'r-2'), 'remove' as SlotCommand, silent)).toThrow('unknown slot command')
    expect(() => runSlotCommand(ws(1, 'r'), 'free', silent)).toThrow('is no slot')
    expect(() => runSlotCommand(ws(null, 'r@x'), 'done', silent)).toThrow('is no slot')
    expect(() => runSlotCommand(ws(2, 'r-2', without), 'free', silent)).toThrow('has no git-slot script')
    expect(() => runSlotCommand(ws(2, 'r-2 & calc'), 'free', silent)).toThrow('unexpected slot name')
  })
})

describe('slotScript', () => {
  it('takes git-slot, else the pre-v5 wt script', () => {
    expect(slotScript({ main: withGitSlot })).toBe('git-slot')
    expect(slotScript({ main: withWt })).toBe('wt')
    expect(slotScript({ main: without })).toBeNull()
  })
})

describe('hasSlotActions', () => {
  it('needs a slot and a git-slot script in the main checkout', () => {
    expect(hasSlotActions(ws(2, 'r-2'))).toBe(true)
    expect(hasSlotActions(ws(2, 'r-2', withWt))).toBe(true)
    expect(hasSlotActions(ws(1, 'r'))).toBe(false)
    expect(hasSlotActions(ws(2, 'r-2', without))).toBe(false)
    expect(hasSlotActions(ws(2, 'r-2', '/nowhere'))).toBe(false)
  })
})
