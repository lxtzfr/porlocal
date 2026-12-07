// The reverse proxy behind the local host names: `http://web-2.veezbot.localhost` -> the port porlocal runs that
// service on right now (looked up per request: it follows port moves). Bodies stream both ways (SSE, uploads),
// WebSocket upgrades are piped raw (Vite HMR), a GET or HEAD reset on a reused connection is sent once more. Never
// fatal: a taken port is said and retried, the ports keep working.

import { createServer, request, type ClientRequest, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { connect, type Socket } from 'node:net'
import type { Logger } from '../log.js'
import { isFree, portHolder } from '../ports.js'
import { processTable } from '../procs.js'

export interface Route {
  host: string
  /** `web-2/web`, `porlocal dashboard`. */
  label: string
  /** Where it runs now; undefined: not running under porlocal. */
  port: number | undefined
  /** Sent upstream instead of the browser's Host (the daemon only answers its own). */
  upstreamHost?: string
  /** What to do to start it, for the page shown when it is down. */
  hint?: string
}

export interface ProxyRoutes {
  lookup(host: string): Route | undefined
  all(): Route[]
}

export interface ProxyStatus {
  port: number
  listening: boolean
  error?: string
}

const RETRY_MS = 60_000

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

function page(res: ServerResponse, status: number, title: string, body: string): void {
  if (res.headersSent) return void res.destroy()
  res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
  res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(title)}</title>
<style>body{font:15px/1.5 system-ui,sans-serif;max-width:760px;margin:40px auto;padding:0 16px;color:#1f2328;background:#fff}
@media(prefers-color-scheme:dark){body{color:#e6edf3;background:#0d1117}a{color:#58a6ff}}code{font-size:13px}li{margin:2px 0}.dim{opacity:.6}</style>
<h1>${escapeHtml(title)}</h1>${body}`)
}

/** The host a request is for: no port, no trailing dot, lower case. */
export const requestHost = (header: string | undefined) => (header ?? '').replace(/:\d+$/, '').replace(/\.$/, '').toLowerCase()

export class Proxy {
  private servers: Server[] = []
  private retry: NodeJS.Timeout | undefined
  readonly status: ProxyStatus

  constructor(
    private readonly port: number,
    private readonly routes: ProxyRoutes,
    private readonly log: Logger,
    /** Called whenever `status` changes. */
    private readonly onChange: () => void = () => {},
  ) {
    this.status = { port, listening: false }
  }

  async start(): Promise<void> {
    clearTimeout(this.retry)
    const error = await this.listen()
    const changed = error !== this.status.error || this.status.listening !== !error
    this.status.listening = !error
    if (error) this.status.error = error
    else delete this.status.error
    if (changed) {
      if (error) this.log.warn(`proxy: not serving the host names, ${error} (ports keep working; retried every ${RETRY_MS / 1000} s)`)
      else this.log.info(`proxy: serving the host names on 127.0.0.1:${this.port}`)
      this.onChange()
    }
    if (error) this.retry = setTimeout(() => void this.start(), RETRY_MS).unref()
  }

  close(): void {
    clearTimeout(this.retry)
    for (const s of this.servers) s.close()
    this.servers = []
  }

  // Free on every stack first: Windows lets 127.0.0.1 be bound beside a server on 0.0.0.0, which would lose its traffic.
  private async listen(): Promise<string | undefined> {
    if (!(await isFree(this.port))) {
      const holder = portHolder(this.port)
      const name = holder ? processTable().get(holder.pid)?.name : undefined
      return `port ${this.port} is taken${holder ? ` by PID ${holder.pid}${name ? ` (${name})` : ''}` : ''}`
    }
    const v4 = this.server()
    const error = await new Promise<string | undefined>((done) => {
      v4.once('error', (err: NodeJS.ErrnoException) => done(`port ${this.port} could not be bound (${err.code ?? err.message})`))
      v4.listen(this.port, '127.0.0.1', () => done(undefined))
    })
    if (error) return error
    this.servers = [v4]
    // Browsers resolve `*.localhost` to ::1 as well; best effort, IPv4 alone works.
    const v6 = this.server()
    v6.once('error', () => {})
    v6.listen(this.port, '::1', () => this.servers.push(v6))
    return undefined
  }

  private server(): Server {
    const server = createServer((req, res) => this.handle(req, res))
    server.on('upgrade', (req, socket, head) => this.upgrade(req, socket as Socket, head))
    return server
  }

  private target(req: IncomingMessage, res: ServerResponse | null): Route | undefined {
    const host = requestHost(req.headers.host)
    const route = this.routes.lookup(host)
    if (!res) return route?.port === undefined ? undefined : route
    if (!route) {
      const all = this.routes.all().sort((a, b) => a.host.localeCompare(b.host))
      const known = host === 'localhost' || host === '127.0.0.1' || host === ''
      const list = all.map((r) => `<li><a href="http://${escapeHtml(r.host)}${this.port === 80 ? '' : `:${this.port}`}/">${escapeHtml(r.host)}</a> <span class="dim">${escapeHtml(r.label)}${r.port === undefined ? ', not running' : ''}</span></li>`).join('')
      page(res, known ? 200 : 404, known ? 'porlocal: local names' : `${host}: no such local name`, `<p>${known ? 'The names porlocal serves' : 'porlocal serves no service under this name. The known ones'}:</p><ul>${list || '<li class="dim">none yet</li>'}</ul>`)
      return undefined
    }
    if (route.port === undefined) {
      page(res, 502, `${host}: not running`, `<p><code>${escapeHtml(route.label)}</code> is not running under porlocal.${route.hint ? ` ${escapeHtml(route.hint)}` : ''}</p>`)
      return undefined
    }
    return route
  }

  private handle(req: IncomingMessage, res: ServerResponse): void {
    const route = this.target(req, res)
    if (!route) return
    const headers = { ...req.headers, 'x-forwarded-host': req.headers.host, 'x-forwarded-proto': 'http', 'x-forwarded-for': req.socket.remoteAddress }
    if (route.upstreamHost) headers.host = route.upstreamHost
    // A GET or HEAD has no body to replay: sent again when its kept-alive connection was closed under it.
    const retryable = req.method === 'GET' || req.method === 'HEAD'
    let up: ClientRequest | undefined
    res.on('close', () => {
      if (!res.writableFinished) up?.destroy()
    })
    const send = (retried: boolean) => {
      // `localhost`: the service may listen on ::1 or 127.0.0.1 only (Node tries both).
      const attempt = request({ host: 'localhost', port: route.port, method: req.method, path: req.url, headers }, (upRes) => {
        res.writeHead(upRes.statusCode ?? 502, upRes.statusMessage, upRes.rawHeaders)
        upRes.pipe(res)
      })
      up = attempt
      attempt.on('error', (err: NodeJS.ErrnoException) => {
        if (res.headersSent) return void res.destroy()
        if (res.destroyed) return
        // The pooled connection the service closed as idle just as this request went out on it (a service whose
        // event loop was blocked closes them late, all at once): a GET or HEAD is safe to send once more.
        if (retryable && !retried && attempt.reusedSocket && err.code === 'ECONNRESET') return send(true)
        page(res, 502, `${route.host}: no answer`, `<p><code>${escapeHtml(route.label)}</code> on port ${route.port}: ${escapeHtml(err.code ?? err.message)}. It may still be starting.</p>`)
      })
      if (retryable) attempt.end()
      else req.pipe(attempt)
    }
    if (retryable) req.resume()
    send(false)
  }

  // The request line and headers are replayed raw on a TCP connection, then both sockets are piped: the 101 answer
  // and the frames go through untouched.
  private upgrade(req: IncomingMessage, socket: Socket, head: Buffer): void {
    const route = this.target(req, null)
    if (!route) return void socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n')
    const up = connect({ host: 'localhost', port: route.port!, autoSelectFamily: true }, () => {
      const lines = [`${req.method} ${req.url} HTTP/${req.httpVersion}`]
      for (let i = 0; i < req.rawHeaders.length; i += 2) {
        const name = req.rawHeaders[i]!
        lines.push(`${name}: ${route.upstreamHost && name.toLowerCase() === 'host' ? route.upstreamHost : req.rawHeaders[i + 1]}`)
      }
      up.write(`${lines.join('\r\n')}\r\n\r\n`)
      if (head.length) up.write(head)
      socket.pipe(up).pipe(socket)
    })
    up.on('error', () => socket.destroy())
    socket.on('error', () => up.destroy())
    socket.on('close', () => up.destroy())
    up.on('close', () => socket.destroy())
  }
}
