import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { LocalDaemons, patientTimeout } from '../src/daemon/localDaemons.js'
import type { Logger } from '../src/log.js'
import type { DaemonEntry } from '../src/my-stack/daemon/registry.mjs'

const log = { info: () => {}, warn: () => {}, error: () => {} } as unknown as Logger
const servers: Server[] = []
afterEach(() => {
  for (const s of servers.splice(0)) s.closeAllConnections(), s.close()
})

/** A daemon's server: its health (with `pid`), `/` an HTML page or a 404, or no answer at all (busy). */
async function serve(pid: number, opts: { page?: boolean; hang?: boolean } = {}): Promise<number> {
  const server = createServer((req, res) => {
    if (opts.hang) return
    if (req.url === '/api/health') return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ name: 'x', pid }))
    if (req.url === '/' && opts.page) return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end('<html></html>')
    res.writeHead(404, { 'content-type': 'application/json' }).end('{}')
  })
  servers.push(server)
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  return (server.address() as AddressInfo).port
}

const entry = (name: string, pid: number, port: number): DaemonEntry => ({
  name, pid, port, url: `http://127.0.0.1:${port}`, version: '1.0.0', buildId: 'b', home: null, startedAt: '', logFile: '',
  health: `http://127.0.0.1:${port}/api/health`, shutdown: `http://127.0.0.1:${port}/api/shutdown`,
})

function setup(entries: DaemonEntry[], selfStale = false) {
  let changed = 0
  const d = new LocalDaemons({ list: () => entries, self: 1, selfStale: () => selfStale, onChange: () => changed++, log, timeoutMs: 300, everyMs: 0 })
  return { d, changes: () => changed }
}

const until = async (check: () => boolean) => {
  for (const end = Date.now() + 3000; !check() && Date.now() < end; ) await new Promise((r) => setTimeout(r, 20))
  expect(check()).toBe(true)
}

describe('LocalDaemons', () => {
  it('probes the others in the background: running with a page, busy, down; this daemon last, never probed', async () => {
    const brain = await serve(10, { page: true })
    const api = await serve(11)
    const blocked = await serve(12, { hang: true })
    const { d, changes } = setup([entry('porlocal', 1, 1), entry('brain', 10, brain), entry('api', 11, api), entry('blocked', 12, blocked), entry('gone', 13, 1)])
    expect(d.list().map((x) => [x.name, x.state])).toEqual([['api', null], ['blocked', null], ['brain', null], ['gone', null], ['porlocal', 'running']])
    await until(() => d.list().every((x) => x.state !== null))
    expect(d.list().map((x) => [x.name, x.state, x.page, x.self])).toEqual([
      ['api', 'running', false, false],
      ['blocked', 'busy', false, false],
      ['brain', 'running', true, false],
      ['gone', 'down', false, false],
      ['porlocal', 'running', false, true],
    ])
    expect(changes()).toBeGreaterThan(0)
  })

  it('a port answered by another process is down; this daemon is stale when its build changed', async () => {
    const port = await serve(99)
    const { d } = setup([entry('brain', 10, port), entry('porlocal', 1, 1)], true)
    await until(() => d.list()[0]!.state !== null)
    expect(d.list().map((x) => x.state)).toEqual(['down', 'stale'])
  })
})

describe('patientTimeout', () => {
  it('lets an answer through when this process blocked its event loop past the deadline (a process scan)', async () => {
    const port = await serve(10)
    const answer = fetch(`http://127.0.0.1:${port}/api/health`, { signal: patientTimeout(50) }).then((r) => r.json())
    for (const end = Date.now() + 300; Date.now() < end; ) {} // blocked, as by a synchronous scan
    await expect(answer).resolves.toMatchObject({ pid: 10 })
  })
})
