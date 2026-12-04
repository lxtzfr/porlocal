// FILE GENERATED - DO NOT EDIT: copied from my-stack (daemon) by `my-stack update`; edit it in the my-stack repo.
import { createHash } from 'node:crypto'
import { readdirSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

/**
 * A short id of the files at `paths` (files or folders, walked recursively, node_modules skipped): path, size and
 * mtime, so any rebuild changes it, even one producing the same bytes. Paths are hashed relative to each root given
 * (never absolute: Windows hands the same folder over with another drive-letter casing). The daemon reports the id it
 * started with; the CLI computes it again: a difference means the daemon runs an older build.
 * @param {readonly string[]} paths
 */
export function buildIdOf(paths) {
  const hash = createHash('sha1')
  /**
   * @param {string} root
   * @param {string} path
   */
  const visit = (root, path) => {
    const rel = relative(root, path).split(sep).join('/')
    let stat
    try {
      stat = statSync(path)
    } catch {
      hash.update(`${rel}:missing\n`)
      return
    }
    if (!stat.isDirectory()) {
      hash.update(`${rel}:${stat.size}:${Math.trunc(stat.mtimeMs)}\n`)
      return
    }
    for (const name of readdirSync(path).sort()) if (name !== 'node_modules') visit(root, join(path, name))
  }
  paths.forEach((path, i) => {
    hash.update(`#${i}\n`)
    visit(path, path)
  })
  return hash.digest('hex').slice(0, 12)
}
