import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// One worker, one small file. Only published rules/roles, Discord IDs and the
// last joke index survive a restart. Never reset on read or parse failures.
export function openStore(directory) {
  mkdirSync(directory, { recursive: true })
  const path = join(directory, 'club.json')
  let data
  let created = false
  try {
    data = JSON.parse(readFileSync(path, 'utf8'))
    if (!data?.roles || !data.posts) throw new Error('Invalid club settings')
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    created = true
    data = { roles: {}, posts: {} }
  }
  return {
    created,
    get data() {
      return data
    },
    update(changes) {
      const next = { ...data, ...changes }
      writeFileSync(path + '.tmp', JSON.stringify(next), { mode: 0o600 })
      renameSync(path + '.tmp', path)
      data = next
    },
  }
}
