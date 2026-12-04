// FILE GENERATED - DO NOT EDIT: copied from my-stack (daemon) by `my-stack update`; edit it in the my-stack repo.
import { isAlive, spawnDaemon } from './proc.mjs'

// A daemon restarting itself (its tray's Restart): it starts this detached, then stops. This waits for its PID to be
// gone (the port free), then starts its `run` command as `start` would. Arguments: the PID, then
// `{ run, logFile }` as JSON.

const [pid, json] = process.argv.slice(2)
const { run, logFile } = JSON.parse(String(json))
for (const end = Date.now() + 30_000; isAlive(Number(pid)) && Date.now() < end; ) await new Promise((resolve) => setTimeout(resolve, 100))
spawnDaemon(run, logFile)
