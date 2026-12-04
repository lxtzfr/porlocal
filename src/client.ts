import { daemon } from './daemonConfig.js'
import { DaemonError } from './my-stack/daemon/daemon.mjs'
import { DAEMON_URL } from './paths.js'

/** One call to the daemon's API (GET, or POST with a JSON body); its `{ error }` thrown as a DaemonError. */
export const api = <T = any>(path: string, body?: unknown): Promise<T> => daemon.request(path, body)

/** Reads a server-sent event stream until the daemon closes it (it stops) or `onEvent` throws. */
export async function streamEvents(path: string, onEvent: (event: string, data: any) => void): Promise<void> {
  const res = await fetch(`${DAEMON_URL}${path}`)
  if (!res.ok || !res.body) throw new DaemonError(((await res.json().catch(() => null)) as any)?.error ?? `HTTP ${res.status}`)
  const decoder = new TextDecoder()
  let buffer = ''
  try {
    for await (const chunk of res.body) {
      buffer += decoder.decode(chunk as Uint8Array, { stream: true })
      let end: number
      while ((end = buffer.indexOf('\n\n')) >= 0) {
        const block = buffer.slice(0, end)
        buffer = buffer.slice(end + 2)
        const event = /^event: (.*)$/m.exec(block)?.[1]
        const data = block.split('\n').filter((l) => l.startsWith('data: ')).map((l) => l.slice(6)).join('\n')
        if (event) onEvent(event, JSON.parse(data))
      }
    }
  } catch (err) {
    // The daemon went away mid-stream: the follow just ends.
    if ((err as Error).name !== 'TypeError') throw err
  }
}

/** Starts the daemon unless it runs; one running stale code is restarted first, said on stderr. */
export async function ensureDaemon(): Promise<void> {
  const { restarted } = await daemon.ensure()
  if (restarted) console.error(`porlocal: ${restarted}`)
}
