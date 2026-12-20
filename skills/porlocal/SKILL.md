---
name: porlocal
description: Running local dev servers through porlocal (the `porlocal` command and its daemon) - `porlocal run <service>` / `up` instead of the raw dev command, `status`, `ports`, `logs`, `stop` / `restart`, `keep`, services started by hand (`zombies`), declaring a service in `localDev.services` (`run`, `stop`, `needs`), local names (`http://web-1.acme.localhost`), `adb reverse` for devices. Use when starting, stopping, restarting or checking a dev server, a port or its logs on a machine where `porlocal --help` answers (lancer le serveur, quel port, voir les logs).
---

# porlocal

porlocal is optional: a project runs without it (`pnpm dev` on its declared port). Where `porlocal --help` answers and
the checkout declares the service in `package.json` `localDev.services`, go through it. Full reference:
`porlocal --help`.

## Running

- Start a service with `porlocal run <service>` (or `porlocal up`: every declared service of the checkout), from the
  checkout's folder; never the raw command (`pnpm dev`, `vite`, a backgrounded shell): a server started by hand has no
  owner, outlives the session, is no one's to stop, and blocks the checkout's next `run`.
- Each checkout (main and slots) runs its own services, each through its own `porlocal run` from its folder.
- The port: the declared one when free, another one otherwise, said in the output and written to every `.env.local`
  that reads it (`--keep-port`: fail instead). Read the real port and URL from that output or `porlocal status`,
  never assume the declared one.
- A service stops 30 s after the session, terminal or IDE that started it ends; `porlocal keep <service>` detaches it
  (it then runs until stopped). `needs` starts what a service depends on first.
- `porlocal stop|restart <service>`; after a change the service does not pick up by itself (an env, a link, a config
  file), restart it. `porlocal logs <service> [-f] [-n <lines>]` for its output.

## Checking

- `porlocal status`: every checkout, its branch, services, ports, links and what runs there by hand. `porlocal ports
  [<port>]`: who holds each port (ok, free, moved, started by hand, another app). `porlocal ls`: processes and owners.
- `porlocal zombies`: dev processes of known checkouts that porlocal did not start (a `pnpm dev` by hand, a leftover).
  Stop one with `porlocal kill <pid>` only once the user agreed: it may be theirs. Never kill by name or port
  (`taskkill /IM`, `Stop-Process -Name`, a port lookup): the user's own servers look identical.
- The dashboard (`porlocal dashboard`, `http://porlocal.localhost`) shows the same, live.

## Declaring a service (`package.json` `localDev`)

- `"services": { "web": { "port": 3000, "run": "pnpm dev" } }`, the port the main checkout's (two
  projects may declare the same one: the second started moves); the dev server reads it from the environment (`.env.local`), never a `--port` flag.
- A detached service (a database in Docker): `run` starts it and returns (`docker compose up -d --wait db`), `stop`
  ends it (`docker compose stop db`), its port from the environment (`"${DB_PORT:-5432}:5432"`).
- `"needs": ["db", "<repo>/<service>"]`: started before it when down.
- Never a `porlocal` script in a project's `package.json`: a clone without porlocal must still run.

## Local names and devices

- Each HTTP service is also `http://[<service>.]<repo>[-<n>].<org>.localhost` with no port (`web-1.acme.localhost`), served by the daemon's proxy
  wherever its port moved; `porlocal hosts` says whether Node and .NET resolve them (`porlocal hosts install`, once,
  asks the user for one Windows prompt).
- A phone or headset reaches a service through `adb reverse`: `porlocal device bind <service> --port <device port>`,
  kept and re-applied on reconnect (`device ls`, `device unbind`).
