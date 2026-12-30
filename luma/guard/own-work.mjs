// What an agent made since the owner last spoke, so it may clear its own drafts away without asking.
import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { filesUnder, MAX_COPY_BYTES } from './guard-core.mjs'

/** A file's own time comes from a clock a little behind this one. */
export const CLOCK = 50

/** What this agent made since the owner last spoke: files its tools wrote, and whatever appeared while one of its own
 *  commands ran. Clearing those away again is its own business; a copy is kept all the same. */
export function ownWork(folder, sessionId, kept = {}) {
  const made = new Map(kept.made ?? [])
  const runs = kept.runs ?? []
  const running = new Map()
  const began = () => {
    try {
      return JSON.parse(readFileSync(join(folder, 'looks', `${String(sessionId).replace(/[^\w.-]/g, '_')}.json`), 'utf8')).began ?? 0
    } catch {
      return 0
    }
  }
  const one = (path, since) => {
    const info = statSync(path, { throwIfNoEntry: false })
    if (!info || info.size > MAX_COPY_BYTES || info.birthtimeMs + CLOCK < since) return false
    return (made.get(path.toLowerCase()) ?? -1) >= since || runs.some(([from, to]) => info.birthtimeMs >= from - CLOCK && info.birthtimeMs <= to + CLOCK)
  }
  return {
    /** For an agent whose checks are a new program each time. */
    state: () => ({ made: [...made].slice(-500), runs }),
    ran: (from, to) => runs.push([from, to]),
    wrote: (path) => made.set(path.toLowerCase(), Date.now()),
    starts: (id) => running.set(id, Date.now()),
    ends(id) {
      if (running.has(id)) runs.push([running.get(id), Date.now()])
      running.delete(id)
      if (runs.length > 500) runs.shift()
    },
    has(path) {
      const since = began()
      if (!statSync(path, { throwIfNoEntry: false })?.isDirectory()) return one(path, since)
      const files = filesUnder(path)
      return one(path, since) && files !== null && files.every((file) => one(file, since))
    }
  }
}
