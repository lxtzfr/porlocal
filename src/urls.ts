// Pure (no node import): the dashboard bundles it as well as the daemon and the CLI.
import type { LocalNamesStatus } from './api.js'

/** A host as URLs carry it: the proxy's port only when it is not 80 (a test daemon). */
export const withProxyPort = (host: string, proxyPort: number) => (proxyPort === 80 ? host : `${host}:${proxyPort}`)

/** Where a browser opens a service: its name while the proxy serves it (browsers resolve `*.localhost`), else its port. */
export const serviceUrl = (names: LocalNamesStatus | undefined, host: string | undefined, port: number) =>
  names?.proxy.listening && host ? `http://${withProxyPort(host, names.proxy.port)}` : `http://localhost:${port}`
