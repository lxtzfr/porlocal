import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { dependsOn, expandCommand, injectedEnv, readBlock, resolveEnv, writeBlock } from '../src/envLocal.js'
import { cachedHostOf } from '../src/hostNames.js'
import { normalize, preferredPort, resolveWorkspace } from '../src/workspace.js'
import { repo, START } from './fixtures.js'

function layout() {
  const root = mkdtempSync(join(tmpdir(), 'porlocal-'))
  const ws = join(root, 'ws')
  const server = repo(ws, 'server', { services: { api: { port: 3001 } }, env: { PORT: '{port:api}', WEB_URL: '{url:web/web}', DATABASE_URL: '{database:DATABASE_URL}' } })
  const web = repo(ws, 'web', { services: { web: { port: 3000 } }, env: { PORT: '{port:web}', VITE_API_URL: '{url:server/api}' } })
  execFileSync('git', ['-C', server, 'worktree', 'add', '-q', '--detach', join(root, 'ws.wt', 'server-2')])
  return { root, server, web, server2: join(root, 'ws.wt', 'server-2') }
}

describe('block', () => {
  it('keeps hand-written lines below the block and the git-slot markers', () => {
    const dir = mkdtempSync(join(tmpdir(), 'porlocal-'))
    writeFileSync(join(dir, '.env.local'), `${START}\nPORT=3000\n# local services: end\nMANUAL=1\n`)
    expect(readBlock(dir)).toEqual({ PORT: '3000' })
    writeBlock(dir, { PORT: '4100' })
    expect(readFileSync(join(dir, '.env.local'), 'utf-8')).toBe(`${START}\nPORT=4100\n# local services: end\nMANUAL=1\n`)
  })
})

describe('workspace + env', () => {
  it('slot ports follow git-slot (+10 per slot), links pick the sibling checkout, database keeps git-slot value', () => {
    const { server2, web } = layout()
    const s2 = resolveWorkspace(server2)
    expect(s2.n).toBe(2)
    expect(preferredPort(s2, 'api')).toBe(3011)
    writeFileSync(join(server2, '.env.local'), `${START}\nDATABASE_URL=postgres://x/app_2\n# local services: end\n`)
    const portOf = (w: string, s: string) => (w === normalize(web) && s === 'web' ? 4100 : preferredPort(resolveWorkspace(w), s))
    expect(resolveEnv(s2, portOf).values).toEqual({ PORT: '3011', WEB_URL: 'http://localhost:4100', DATABASE_URL: 'postgres://x/app_2' })
  })

  it('a line below the block wins in what a process gets', () => {
    const { web } = layout()
    writeFileSync(join(web, '.env.local'), `${START}
PORT=3000
VITE_API_URL=http://localhost:3001
# local services: end
VITE_API_URL=http://other:3001
`)
    expect(injectedEnv({ path: web }, { PORT: '3000', VITE_API_URL: 'http://localhost:3001' })).toEqual({ PORT: '3000', VITE_API_URL: 'http://other:3001' })
  })

  it('finds dependents through links and expands commands', () => {
    const { server, server2, web } = layout()
    const w = resolveWorkspace(web)
    expect(dependsOn(w, normalize(server), 'api')).toBe(true)
    expect(dependsOn(w, normalize(server2), 'api')).toBe(false)
    expect(dependsOn({ ...w, links: { server: 2 } }, normalize(server2), 'api')).toBe(true)
    const portOf = (ws: string, s: string) => preferredPort(resolveWorkspace(ws), s)
    expect(expandCommand('vite --port {port} --api {url:server/api}', w, 'web', 4100, portOf)).toBe('vite --port 4100 --api http://localhost:3001')
  })

  it('renders {url:...} with the host names of git-slot when they are served, {port:...} unchanged', () => {
    const { server, web } = layout()
    const w = resolveWorkspace(web)
    const portOf = (ws: string, s: string) => preferredPort(resolveWorkspace(ws), s)
    // No origin remote: the org is the parent folder (`ws`).
    const hostOf = cachedHostOf()
    expect(resolveEnv(w, portOf, hostOf).values).toEqual({ PORT: '3000', VITE_API_URL: 'http://server.ws.localhost' })
    expect(resolveEnv(resolveWorkspace(server), portOf, hostOf).values.WEB_URL).toBe('http://web.ws.localhost')
    expect(expandCommand('vite --open {url} --api {url:server/api}', w, 'web', 4100, portOf, hostOf)).toBe('vite --open http://web.ws.localhost --api http://server.ws.localhost')
    // A service declared without a port has no name: it keeps its port rather than losing the key.
    expect(hostOf({ path: normalize(web), main: normalize(web), repo: 'web', n: 1, service: 'nope' })).toBeUndefined()
  })
})
