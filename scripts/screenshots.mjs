#!/usr/bin/env node
// The showcase page's screenshots (docs/): serves the built dashboard (dist/dashboard, `pnpm build` first) with a
// made-up machine (an "Acme" org, a blog, a phone), never the real daemon nor your projects, and captures it in a
// headless Chrome of its own (a throwaway profile). Chrome from CHROME, else its Windows / macOS / Linux default path.
//   node scripts/screenshots.mjs [out]    (default: docs/screenshots)
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = resolve(process.argv[2] ?? join(REPO, 'docs', 'screenshots'))
const { dashboardFile } = await import(new URL(`file:///${join(REPO, 'dist', 'daemon', 'static.js').replace(/\\/g, '/')}`))

// ---- The made-up machine -------------------------------------------------------------------------------------------
const now = Date.now()
const min = 60_000
const owner = { pid: 9120, name: 'Code.exe' }
const proc = (workspace, label, service, port, cmd, startedAgo, extra = {}) => ({
  id: `${workspace}#${service}`, name: `${label}/${service}`, workspace, label, service, port, cmd, pid: 10_000 + port, owner, graceMs: 30_000,
  status: 'ready', startedAt: now - startedAgo, logFile: `${label}-${service}.log`, ownerAlive: true, ...extra,
})
const A = 'C:/dev/acme'
const remote = (slug) => ({ slug, url: `https://github.com/${slug}` })
const link = (key, workspace, service, port, status = 'ok', extra = {}) => ({ key, workspace, service, port, status, ...extra })
const checkout = (path, slug, label, slot, branch, declared, uses = [], usedBy = [], extra = {}) => ({
  path, repo: label.replace(/-\d+$/, ''), slot, free: false, slotActions: slot !== null && slot > 1, label,
  remote: slug ? remote(slug) : null, branch, issueUrl: null, declared: declared.map(([service, run]) => ({ service, run })), uses, usedBy,
  hosts: Object.fromEntries(declared.filter(() => hostOf[label]).map(([service]) => [service, hostOf[label]])), ...extra,
})

const processes = [
  proc(`${A}/workspace`, 'workspace', 'db', 5432, 'docker compose up -d --wait postgres', 3 * 60 * min, { stopCmd: 'docker compose stop postgres' }),
  proc(`${A}/workspace`, 'workspace', 'cache', 6379, 'docker compose up -d --wait redis', 3 * 60 * min, { stopCmd: 'docker compose stop redis' }),
  proc(`${A}/api`, 'api', 'api', 4310, 'pnpm dev', 3 * 60 * min),
  proc(`${A}/web`, 'web', 'web', 4311, 'pnpm dev', 2 * 60 * min),
  proc(`${A}/mobile`, 'mobile', 'metro', 8081, 'pnpm start', 25 * min),
  proc(`${A}.wt/api-2`, 'api-2', 'api', 4320, 'pnpm dev', 12 * min, { owner: { pid: 7712, name: 'claude.exe' } }),
  proc(`${A}.wt/web-2`, 'web-2', 'web', 4321, 'pnpm dev', 12 * min, { owner: { pid: 7712, name: 'claude.exe' } }),
  proc('C:/dev/blog', 'blog', 'web', 3000, 'pnpm dev', 48 * min),
  proc('C:/dev/notes', 'notes', 'docs', 4500, 'pnpm docs:dev', 2 * 24 * 60 * min, { status: 'stopped', stopReason: 'stopped by request', owner: null }),
]
// Local names (wt's): the databases are `"http": false`, so they keep their port.
const host = (label, owner) => `${label}.${owner}.localhost`
const hostOf = { api: host('api', 'acme'), web: host('web', 'acme'), mobile: host('mobile', 'acme'), 'api-2': host('api-2', 'acme'), 'web-2': host('web-2', 'acme'), blog: host('blog', 'you'), notes: host('notes', 'you') }
for (const p of processes) p.url = hostOf[p.label] ? `http://${hostOf[p.label]}` : `http://localhost:${p.port}`
const leases = processes.map((p) => ({ workspace: p.workspace, service: p.service, port: p.port }))
const state = {
  processes,
  names: { active: true, proxy: { port: 80, listening: true }, hosts: { helper: 'installed', inSync: true }, dashboard: 'http://porlocal.localhost' },
  leases,
  bindings: [{ workspace: `${A}/mobile`, service: 'metro', devicePort: 8081, device: 'all', hostPort: 8081 }],
  devices: ['Pixel 8 · 3A1B2C'],
  adb: true,
}

const checkouts = [
  checkout(`${A}/workspace`, 'acme/workspace', 'workspace', 1, 'main', [['db', 'docker compose up -d --wait postgres'], ['cache', 'docker compose up -d --wait redis']], [], [
    { workspace: `${A}/api`, label: 'api', key: 'DATABASE_URL', service: 'db', status: 'ok' },
    { workspace: `${A}/api`, label: 'api', key: 'REDIS_URL', service: 'cache', status: 'ok' },
  ]),
  checkout(`${A}/api`, 'acme/api', 'api', 1, 'main', [['api', 'pnpm dev']], [
    link('DATABASE_URL', `${A}/workspace`, 'db', 5432),
    link('REDIS_URL', `${A}/workspace`, 'cache', 6379),
  ], [
    { workspace: `${A}/web`, label: 'web', key: 'API_URL', service: 'api', status: 'ok' },
    { workspace: `${A}/mobile`, label: 'mobile', key: 'API_URL', service: 'api', status: 'ok' },
  ]),
  checkout(`${A}/web`, 'acme/web', 'web', 1, 'main', [['web', 'pnpm dev']], [link('API_URL', `${A}/api`, 'api', 4310)]),
  checkout(`${A}/mobile`, 'acme/mobile', 'mobile', 1, 'main', [['metro', 'pnpm start']], [link('API_URL', `${A}/api`, 'api', 4310)]),
  checkout(`${A}.wt/api-2`, 'acme/api', 'api-2', 2, '42-search', [['api', 'pnpm dev']], [link('DATABASE_URL', `${A}/workspace`, 'db', 5432)], [], { issueUrl: 'https://github.com/acme/api/issues/42' }),
  checkout(`${A}.wt/web-2`, 'acme/web', 'web-2', 2, '42-search', [['web', 'pnpm dev']], [
    link('API_URL', `${A}.wt/api-2`, 'api', 4320, 'stale', { written: 'http://api.acme.localhost', expected: 'http://api-2.acme.localhost' }),
  ], [], { issueUrl: 'https://github.com/acme/web/issues/42' }),
  checkout('C:/dev/blog', 'you/blog', 'blog', 1, 'main', [['web', 'pnpm dev']]),
  checkout('C:/dev/notes', 'you/notes', 'notes', 1, 'main', [['docs', 'pnpm docs:dev']]),
  checkout('C:/dev/dotfiles', 'you/dotfiles', 'dotfiles', 1, 'main', []),
  checkout('C:/dev/cli', 'you/cli', 'cli', 1, 'release/2.0', [['watch', 'pnpm build --watch']]),
]
const group = (paths, kind, name, label, project, branch = 'main', extra = {}) => ({ id: paths[0], kind, workspace: null, name, project, label, branch, issueUrl: null, paths, ...extra })
const groups = [
  group([`${A}/api`, `${A}/web`, `${A}/mobile`, `${A}/workspace`], 'linked', 'acme/api + acme/mobile + acme/web + acme/workspace', 'acme/api + acme/mobile + acme/web + acme/workspace', 'Acme'),
  group([`${A}.wt/api-2`, `${A}.wt/web-2`], 'linked', 'acme/api + acme/web', 'acme/api + acme/web · slot 2', 'Acme', '42-search', { issueUrl: 'https://github.com/acme/api/issues/42' }),
  group(['C:/dev/blog'], 'solo', 'you/blog', 'you/blog', null),
  group(['C:/dev/cli'], 'solo', 'you/cli', 'you/cli', null, 'release/2.0'),
  group(['C:/dev/dotfiles'], 'solo', 'you/dotfiles', 'you/dotfiles', null),
  group(['C:/dev/notes'], 'solo', 'you/notes', 'you/notes', null),
]
const ports = processes.filter((p) => p.status === 'ready').map((p) => ({ port: p.port, status: 'ok', expected: { workspace: p.workspace, service: p.service }, holder: { kind: 'porlocal', id: p.id, pid: p.pid } }))
// A dev server of the blog started by hand in a terminal, outside porlocal.
const zombies = [{ pid: 21844, name: 'node.exe', cmd: 'node C:/dev/blog/node_modules/.bin/astro preview --port 3001', ports: [3001], checkout: 'C:/dev/blog', root: 21840, orphan: true }]
// Local daemons announced to porlocal: one with a page, one blocked for a moment; porlocal itself (running) is not shown.
const daemon = (name, port, version, state, page = false, self = false) => ({ name, port, pid: 30_000 + port, url: `http://127.0.0.1:${port}`, version, state, page, self })
const daemons = [daemon('notes', 3201, '0.18.0', 'running', true), daemon('backup', 3390, '1.0.0', 'busy'), daemon('porlocal', 4780, '0.1.0', 'running', false, true)]
const machine = { zombies, ports, checkouts, groups, daemons }

const LOG = `> acme-api@1.8.0 dev C:\\dev\\acme\\api
> tsx watch src/main.ts

[api] config: PORT=4310 DATABASE_URL=postgres://localhost:5432/acme REDIS_URL=redis://localhost:6379
[api] database: connected (postgres 16.4), 0 pending migration
[api] cache: connected
[api] listening on http://localhost:4310
GET /health 200 2ms
GET /v1/products?limit=20 200 18ms
POST /v1/cart/items 201 31ms
GET /v1/cart 200 9ms
[watch] change in src/routes/search.ts, restarting
[api] listening on http://localhost:4310
GET /v1/search?q=lamp 200 42ms
`

// ---- The server: the dashboard's files and the API it reads --------------------------------------------------------
const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://x')
  const json = (body) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body))
  const sse = (events) => {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
    for (const [event, data] of events) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
  }
  if (url.pathname === '/api/events') return sse([['state', state], ['machine', machine]])
  if (url.pathname === '/api/state') return json(state)
  if (url.pathname === '/api/machine') return json(machine)
  if (url.pathname === '/api/logs/stream') return sse([['reset', LOG]])
  const f = dashboardFile(url.pathname)
  res.writeHead(f.status, f.headers).end(f.body)
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${server.address().port}`

// ---- Chrome over the DevTools protocol -----------------------------------------------------------------------------
const CHROME = process.env.CHROME ?? [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((p) => existsSync(p))
if (!CHROME) throw new Error('no Chrome found: set CHROME to its path')
const profile = mkdtempSync(join(tmpdir(), 'porlocal-shots-'))
const PORT = 9300 + Math.floor(Math.random() * 500)
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--hide-scrollbars', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let page
for (let i = 0; i < 60 && !page; i++) {
  await sleep(250)
  try { page = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((t) => t.type === 'page') } catch {}
}
if (!page) throw new Error('Chrome did not start')
const ws = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((r) => ws.addEventListener('open', r))
let seq = 0
const pending = new Map()
const errors = []
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data)
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id) }
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text)
})
const send = (method, params = {}) => new Promise((r, j) => {
  const id = ++seq
  pending.set(id, (m) => (m.error ? j(new Error(`${method}: ${m.error.message}`)) : r(m.result)))
  ws.send(JSON.stringify({ id, method, params }))
})
await send('Runtime.enable')
await send('Page.enable')

async function shot(name, path, { dark = false, width = 1280, height = 800, before } = {}) {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: false })
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] })
  // The theme toggle's choice is kept in localStorage: cleared, the page follows prefers-color-scheme.
  await send('Page.navigate', { url: `${base}/` })
  await sleep(300)
  await send('Runtime.evaluate', { expression: 'localStorage.clear()' })
  await send('Page.navigate', { url: base + path })
  await sleep(1500)
  if (before) {
    await send('Runtime.evaluate', { expression: before })
    await sleep(900)
  }
  const { data } = await send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(join(OUT, `${name}.png`), Buffer.from(data, 'base64'))
  console.log(`[shots] ${name}.png`)
}

mkdirSync(OUT, { recursive: true })
try {
  await shot('home', '/', { dark: true, height: 640 })
  await shot('home-light', '/', { height: 640 })
  await shot('project', '/p/acme', { dark: true, height: 1000 })
  await shot('project-light', '/p/acme', { height: 1000 })
  // The api's log, opened from its line.
  await shot('logs', '/p/acme', { dark: true, before: `[...document.querySelectorAll('.line')].find((l) => l.querySelector('.name')?.textContent === 'api').querySelector('[aria-label="Logs"]').click()` })
  // The issues of the machine, from the header.
  await shot('issues', '/', { dark: true, height: 640, before: `[...document.querySelectorAll('button')].find((b) => /to look at/.test(b.textContent)).click()` })
} finally {
  ws.close()
  chrome.kill()
  server.close()
  await sleep(500)
  try { rmSync(profile, { recursive: true, force: true }) } catch {}
}
if (errors.length) {
  console.error(`[shots] page errors:\n${errors.join('\n')}`)
  process.exit(1)
}
