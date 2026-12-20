# Porlocal

Optional local dev helper for Windows: it leases ports, launches and supervises the dev servers of your projects, keeps
device port mappings (`adb reverse`) and shows everything in a dashboard. A project never needs it: it runs with a plain
`pnpm dev` (the declared port) and porlocal only fills the same `.env.local` block `pnpm git-slot env` writes.

![porlocal: a card per project, what runs and its ports](https://porlocal.lxtz.fr/screenshots/home.png)

More screenshots on [porlocal.lxtz.fr](https://porlocal.lxtz.fr).

## Features

- **Ports**: each service gets its declared port when free, another one when not (said, never silently), and every
  `.env.local` reading it is rewritten; `porlocal ports` shows who holds each port. A removed checkout's ports are
  released on their own.
- **Local names**: every HTTP service of a known checkout is also `http://<name>` with no port
  (`http://web-1.acme.localhost`, named by git-slot), served by the daemon's proxy on `127.0.0.1:80` wherever its port moved,
  WebSocket included; the dashboard is `http://porlocal.localhost`. `porlocal hosts install` (once, one Windows prompt)
  makes Node and .NET resolve the names too, and `.env.local` URLs then use them; `porlocal hosts` says where it stands.
- **Supervised dev servers**: started by `porlocal run` / `up` or from the dashboard, they stop when the terminal, IDE or
  Claude Code session that started them ends (30 s grace), unless kept; they outlive a daemon restart.
- **Dashboard** (`porlocal dashboard`, served by the daemon on `127.0.0.1:4780`, pushed live):
  - a card per project: what runs, its ports one click away, how many things need a look; idle projects as small
    cards;
  - an org with a workspace repo (`acme/workspace`) is one project with all its repos, named by that repo's
    `*.code-workspace`, else the org; elsewhere, repos linked by their env and a ticket's worktree slots go together;
  - a page per project: its issues first (a port taken, a stale `.env.local`, a crash, an owner gone, a dev server
    started by hand), then its repos and their env links, one line per service with start / stop / restart / logs;
  - live logs, light and dark themes.
- **Devices**: `adb reverse` mappings kept for every connected phone, re-applied when it reconnects.
- **Tray icon** (Windows), shown while the daemon runs: green or yellow, a balloon when something changes, the
  dashboard on click, the running services, the daemon's log, restart and stop in its menu.
- **Other local daemons**: one announcing itself in `~/.porlocal/daemons/<name>.json` (`name`, `port`, `pid`, `url`,
  `version`) is listed by `porlocal status` and `porlocal ports` on its own port, never as a conflict or a process
  started by hand, and on the dashboard's home: answering or busy, a link when it serves a page.

## Install

`pnpm install`, `pnpm build`, then `pnpm link --global` for the `porlocal` command. `porlocal --help` lists every command.

## Run a project with porlocal

1. Declare its dev servers in the project's `package.json` (the port is the main checkout's; two projects may declare the same one, the one started second moves):

   ```json
   "localDev": {
     "services": { "web": { "port": 3000, "run": "pnpm dev" } },
     "env": { "PORT": "{port:web}" }
   }
   ```

2. Make the dev server read its port from the environment, never from a `--port` flag (Vite:
   `server: { port: Number(process.env.PORT ?? loadEnv('development', process.cwd(), 'PORT').PORT) || 3000, strictPort: true }`).
3. `pnpm git-slot env` once in the checkout (writes `PORT=...` in `.env.local`), then `porlocal up` from it (every service) or
   `porlocal run web`.

If the declared port is taken, porlocal says so and starts the service on another one, rewriting `.env.local`: whatever
else reads the port (a script, an agent, an OAuth redirect URL) must read `.env.local` too, or it keeps aiming at the
declared one. `porlocal status` shows each checkout, its services, and what runs there outside porlocal (a `pnpm dev` by
hand, a leftover); `porlocal ports` shows who holds each port.

A service that runs detached (a database in Docker) also declares `stop`: `run` starts it and returns, `stop` ends it,
and its port comes from the environment (`ports: ["${DB_PORT:-5432}:5432"]` in the compose file):

```json
"localDev": {
  "services": { "db": { "port": 5432, "run": "docker compose up -d --wait db", "stop": "docker compose stop db" } },
  "env": { "DB_PORT": "{port:db}" }
}
```

`needs` lists what to start before a service, as `<service>` or `<repo>/<service>`; `porlocal run` starts what is down:

```json
"api": { "port": 3000, "run": "pnpm dev", "needs": ["db", "workspace/stream"] }
```

Do not add a `porlocal` script to a project's `package.json`: the tool is optional, a clone without it must still work.

## Daily use

With Claude Code installed, the daemon links its skill (`skills/porlocal/`) into `~/.claude/skills`: every session on
the machine then starts dev servers with `porlocal run`, reads `porlocal status` and never kills one by hand.


`porlocal logs <service> -f`, `porlocal stop|restart <service>`, `porlocal dashboard`, `porlocal daemon autostart on`
(daemon and tray icon at login). A service stops when the terminal, IDE or Claude Code session that started it ends
(30 s grace); `porlocal keep <service>` detaches it from its owner.

## Development

- `pnpm build` (the CLI and daemon in `dist/`, then the dashboard in `dist/dashboard/`; a running daemon of this
  checkout's build is restarted on the new one), `pnpm test`, `pnpm typecheck`; `porlocal run dashboard` for the dashboard
  with hot reload (`pnpm dev:dashboard`, Vite on `DASHBOARD_PORT`, `/api` proxied to the daemon).
- `node dist/cli.js daemon dev` in a checkout other than the installed daemon's (or with `PORLOCAL_DEV=1`): a dev
  instance `porlocal@<branch>` beside the installed one, with `tsc --watch` alongside and a restart on every rebuild;
  its own port and state (`~/.porlocal/dev/<branch>`), no autostart; the proxy on :80, the hosts file and adb reverse
  stay with the installed daemon. Every `daemon` command from that checkout acts on it.
- `docs/` is the showcase page, published by GitHub Pages on [porlocal.lxtz.fr](https://porlocal.lxtz.fr);
  `pnpm screenshots` retakes its screenshots on a made-up machine (after `pnpm build`, needs Chrome or Edge).

## License

[MIT](LICENSE.md)
