import { defineConfig } from 'vitest/config'

export default defineConfig({
  // Run from a worktree, the code would be a dev instance (state under PORLOCAL_HOME/dev/<branch>), not the daemon
  // the tests set up in their temp PORLOCAL_HOME.
  test: { env: { PORLOCAL_DEV: '0' } },
})
