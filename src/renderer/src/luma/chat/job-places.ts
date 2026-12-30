// 小卡放在聊天里的哪儿：跟在提起它的那一轮后面；改了要求就挪到最新的那句后面。一件事始终只有一张。
import type { LumaJob } from '../../../../shared/luma/luma-contract'
import type { LumaRow } from './chat-rows'

/** Same clock on both sides, but a card's start is written a moment after the words that asked for it. */
const SLACK_MS = 1500

export function placeJobs(
  rows: readonly LumaRow[],
  jobs: readonly LumaJob[],
  hasOlder: boolean
): LumaRow[] {
  const placed = [...rows]
  const first = rows.find((row) => row.at !== null)?.at ?? null
  const loaded = (at: number): boolean => !hasOlder || first === null || at >= first
  for (const job of jobs) {
    for (const { id, text, at, via } of job.requirements.toReversed()) {
      const key = `${job.id}/${id}`
      if (via === 'card' && loaded(at)) {
        const next = placed.findIndex((row) => row.at !== null && row.at > at)
        placed.splice(next < 0 ? placed.length : next, 0, {
          kind: 'added',
          key: `added:${key}`,
          at,
          title: job.title,
          text
        })
      }
    }
  }
  for (const job of jobs) {
    // The reply that hands work over names files that work has yet to make; their card comes with the result.
    const from = placed.findLastIndex((row) => row.kind === 'me' && (row.at ?? 0) <= job.startedAt)
    const to = placed.findIndex((row, index) => index > from && row.kind === 'me')
    for (let at = Math.max(from, 0); at < (to < 0 ? placed.length : to); at += 1) {
      const row = placed[at]!
      if (row.kind === 'bot' && !row.job && row.files.length > row.wrote.length) {
        placed[at] = { ...row, files: row.files.filter((path) => row.wrote.includes(path)) }
      }
    }
  }
  for (const job of jobs) {
    // A finished job's result is a message of its own.
    if (job.state === 'done') {
      continue
    }
    const at = Math.max(job.startedAt, ...job.requirements.map((entry) => entry.at))
    if (!loaded(at)) {
      continue
    }
    const opens = (row: LumaRow): boolean => row.kind === 'me' || row.kind === 'added'
    const turn = placed.findLastIndex((row) => opens(row) && (row.at ?? 0) <= at + SLACK_MS)
    const after = placed.findIndex((row, index) => index > turn && (opens(row) || row.kind === 'when'))
    placed.splice(after < 0 ? placed.length : after, 0, {
      kind: 'job',
      key: `job:${job.id}`,
      at,
      job
    })
  }
  return placed
}
