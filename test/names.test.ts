import { describe, expect, it } from 'vitest'
import { processLabel } from '../src/projectView.js'
import { shortLabels } from '../src/workspace.js'

describe('shortLabels', () => {
  it('the folder name while it is unique, a longer tail only where two paths end alike', () => {
    const labels = shortLabels(['C:/Git/veezbot/workspace', 'C:/Git/TRASIM/workspace', 'C:/Git/lxtzfr/porlocal', 'D:/Projets/veezbot/workspace'])
    expect(labels.get('C:/Git/lxtzfr/porlocal')).toBe('porlocal')
    expect(labels.get('C:/Git/TRASIM/workspace')).toBe('TRASIM/workspace')
    expect(labels.get('C:/Git/veezbot/workspace')).toBe('Git/veezbot/workspace')
    expect(labels.get('D:/Projets/veezbot/workspace')).toBe('Projets/veezbot/workspace')
  })
})

describe('processLabel', () => {
  const at = (cmd: string, checkout = 'C:/Git/app') => processLabel({ name: 'node.exe', cmd, checkout })
  it('names a process started outside porlocal from its command line', () => {
    expect(at('node   "C:\\Git\\app\\node_modules\\.bin\\\\..\\vite\\bin\\vite.js" dev')).toBe('vite dev')
    expect(at('"C:\\Program Files\\nodejs\\node.exe" C:\\Git\\app\\bin\\brain.mjs daemon run')).toBe('brain daemon run')
    expect(at('node  --enable-source-maps C:\\Git\\app\\dist\\src\\main')).toBe('dist/src/main')
    expect(at('git.exe status')).toBe('node status')
    expect(at('node.exe')).toBe('node.exe')
  })
})
