import { createServer, request, type Server } from 'node:http'
import { connect } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Proxy, requestHost, type Route } from '../src/daemon/proxy.js'

const silent = { info: () => {}, warn: () => {}, error: () => {} }
const base = 26000 + Math.floor(Math.random() * 3000) * 2
const PROXY = base
const UPSTREAM = base + 1

// An upstream answering who it was asked for, streaming a slow body, and accepting a raw upgrade.
// '/drop-reused': the connection closed when it already served a request (an idle one the service drops as the
// proxy reuses it).
const served = new WeakSet<object>()
const upstream: Server = createServer((req, res) => {
  const reused = served.has(req.socket)
  served.add(req.socket)
  if (req.url === '/drop-reused' && reused) return void req.socket.destroy()
  if (req.url === '/stream') {
    res.writeHead(200, { 'content-type': 'text/plain', 'set-cookie': ['a=1', 'b=2'] })
    res.write('first ')
    setTimeout(() => res.end('second'), 300)
    return
  }
  let body = ''
  req.on('data', (c) => (body += c))
  req.on('end', () => res.end(JSON.stringify({ host: req.headers.host, forwarded: req.headers['x-forwarded-host'], url: req.url, body })))
})
upstream.on('upgrade', (req, socket) => {
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nX-Host: ${req.headers.host}\r\n\r\n`)
  socket.on('data', (d) => socket.write(`echo:${d}`))
})

let port: number | undefined = UPSTREAM
const routes = {
  lookup: (host: string): Route | undefined =>
    host === 'web.acme.localhost' ? { host, label: 'web/web', port } : host === 'porlocal.localhost' ? { host, label: 'dashboard', port: UPSTREAM, upstreamHost: '127.0.0.1:4780' } : undefined,
  all: () => [{ host: 'web.acme.localhost', label: 'web/web', port }],
}
const proxy = new Proxy(PROXY, routes, silent)

function get(host: string, path = '/', body?: string): Promise<{ status: number; text: string; headers: Record<string, unknown>; firstChunkAt: number; endAt: number }> {
  return new Promise((resolve, reject) => {
    const started = Date.now()
    const req = request({ host: '127.0.0.1', port: PROXY, path, method: body ? 'POST' : 'GET', headers: { host } }, (res) => {
      let text = ''
      let firstChunkAt = 0
      res.on('data', (c) => {
        firstChunkAt ||= Date.now() - started
        text += c
      })
      res.on('end', () => resolve({ status: res.statusCode!, text, headers: res.headers, firstChunkAt, endAt: Date.now() - started }))
    })
    req.on('error', reject)
    req.end(body)
  })
}

beforeAll(async () => {
  await new Promise<void>((r) => upstream.listen(UPSTREAM, '127.0.0.1', () => r()))
  await proxy.start()
})
afterAll(() => {
  proxy.close()
  upstream.close()
})

describe('proxy', () => {
  it('listens, says so', () => {
    expect(proxy.status).toEqual({ port: PROXY, listening: true })
  })

  it('forwards by Host, the Host kept, the body passed', async () => {
    const r = await get(`web.acme.localhost:${PROXY}`, '/a?b=1', 'hello')
    expect(r.status).toBe(200)
    expect(JSON.parse(r.text)).toEqual({ host: `web.acme.localhost:${PROXY}`, forwarded: `web.acme.localhost:${PROXY}`, url: '/a?b=1', body: 'hello' })
  })

  it('sends a GET once more when the service closed the reused connection under it', async () => {
    await get('web.acme.localhost', '/warm')
    const r = await get('web.acme.localhost', '/drop-reused')
    expect(r.status).toBe(200)
    expect(JSON.parse(r.text).url).toBe('/drop-reused')
  })

  it('streams the body as it comes, repeated headers kept', async () => {
    const r = await get('web.acme.localhost', '/stream')
    expect(r.text).toBe('first second')
    expect(r.firstChunkAt).toBeLessThan(r.endAt - 150)
    expect(r.headers['set-cookie']).toEqual(['a=1', 'b=2'])
  })

  it('rewrites the Host for the dashboard (the daemon answers only its own)', async () => {
    expect(JSON.parse((await get('porlocal.localhost')).text).host).toBe('127.0.0.1:4780')
  })

  it('pipes a WebSocket upgrade both ways', async () => {
    const socket = connect(PROXY, '127.0.0.1')
    let got = ''
    socket.on('data', (d) => (got += d))
    socket.write('GET /hmr HTTP/1.1\r\nHost: web.acme.localhost\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n')
    await new Promise((r) => setTimeout(r, 300))
    socket.write('ping')
    await new Promise((r) => setTimeout(r, 300))
    socket.destroy()
    expect(got).toMatch(/^HTTP\/1\.1 101/)
    expect(got).toContain('X-Host: web.acme.localhost')
    expect(got).toContain('echo:ping')
  })

  it('an unknown name: 404 listing the known ones; a known one not running: 502', async () => {
    const r = await get('nope.localhost')
    expect(r.status).toBe(404)
    expect(r.text).toContain('web.acme.localhost')
    port = undefined
    const down = await get('web.acme.localhost')
    port = UPSTREAM
    expect(down.status).toBe(502)
    expect(down.text).toContain('not running under porlocal')
  })

  it('a taken port is said, never thrown', async () => {
    const other = new Proxy(PROXY, routes, silent)
    await other.start()
    other.close()
    expect(other.status.listening).toBe(false)
    expect(other.status.error).toMatch(new RegExp(`port ${PROXY} is taken`))
  })

  it('reads the host without port, trailing dot or case', () => {
    expect(requestHost('Web.Acme.localhost.:80')).toBe('web.acme.localhost')
  })
})
