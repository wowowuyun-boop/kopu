// 没在看的时候，哪个 Bot 说了新的话：左栏写着几条没看，点开就消失。
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { botRefKey } from '@/lib/bot-hosts'
import type { Bot } from '../../../../shared/bot-types'
import { readUnread } from '../backend/luma-calls'
import type { LumaBotLine } from './bot-lines'

const KEY = 'luma.seen'
const listeners = new Set<() => void>()

function read(): Record<string, number> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    return typeof saved === 'object' && saved !== null ? (saved as Record<string, number>) : {}
  } catch {
    return {}
  }
}
let seen = read()

function set(next: Record<string, number>): void {
  seen = next
  localStorage.setItem(KEY, JSON.stringify(seen))
  listeners.forEach((listener) => listener())
}
const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** What each Bot's saved time becomes: the one looked at, and any met for the first time, count as read. */
export function nextSeen(
  saved: Readonly<Record<string, number>>,
  lines: ReadonlyMap<string, Pick<LumaBotLine, 'at'>>,
  open: string | null
): Record<string, number> {
  const next = { ...saved }
  for (const [key, { at }] of lines) {
    if (saved[key] === undefined || (key === open && at > saved[key])) {
      next[key] = at
    }
  }
  return next
}

const onSight = (listener: () => void): (() => void) => {
  document.addEventListener('visibilitychange', listener)
  return () => document.removeEventListener('visibilitychange', listener)
}
const inSight = (): boolean => !document.hidden

/** Bots with something new, by `botRefKey`. `open`: the one whose chat is on screen, which nobody reads while the
 *  window is put away. */
export function useUnseenBots(
  bots: readonly Bot[],
  lines: ReadonlyMap<string, LumaBotLine>,
  open: Bot | null
): ReadonlySet<string> {
  const saved = useSyncExternalStore(subscribe, () => seen)
  const looking = useSyncExternalStore(onSight, inSight)
  const openKey = open && looking ? botRefKey(open) : null
  useEffect(() => {
    const next = nextSeen(seen, lines, openKey)
    if (Object.keys(next).some((key) => next[key] !== seen[key])) {
      set(next)
    }
  }, [lines, openKey])
  return useMemo(
    () =>
      new Set(
        bots.map(botRefKey).filter((key) => {
          const line = lines.get(key)
          return key !== openKey && line && !line.working && line.at > (saved[key] ?? Infinity)
        })
      ),
    [bots, lines, openKey, saved]
  )
}

/** How many of those are the owner's to read. None: it only answered another Bot, which is no news. `counts` is of the
 *  Bots asked about so far; one not counted yet shows nothing until it is. */
export function unreadOf(
  fresh: readonly { id: string; key: string }[],
  counts: Readonly<Record<string, number>>
): ReadonlyMap<string, number> {
  return new Map(fresh.flatMap(({ id, key }) => (counts[id] ? [[key, counts[id]] as const] : [])))
}

/** How many answers each of those Bots gave the owner since, by `botRefKey`. */
export function useUnreadCounts(
  bots: readonly Bot[],
  lines: ReadonlyMap<string, LumaBotLine>,
  unseen: ReadonlySet<string>
): ReadonlyMap<string, number> {
  const [counts, setCounts] = useState<Readonly<Record<string, number>>>({})
  const fresh = bots.filter((bot) => unseen.has(botRefKey(bot)))
  const asked = fresh.map((bot) => `${bot.id}\n${botRefKey(bot)}\n${lines.get(botRefKey(bot))?.at ?? 0}`).join('\n\n')
  useEffect(() => {
    if (!asked) {
      return
    }
    let gone = false
    const since = Object.fromEntries(
      asked.split('\n\n').flatMap((entry) => {
        const [id, key] = entry.split('\n')
        const at = seen[key!]
        return at === undefined ? [] : [[id!, at]]
      })
    )
    readUnread(since).then(
      (next) => !gone && setCounts(next),
      (error: unknown) => {
        console.warn('[luma] unread answers were not counted', error)
        // Better one too many than new words nobody hears of.
        if (!gone) {
          setCounts(Object.fromEntries(Object.keys(since).map((id) => [id, 1])))
        }
      }
    )
    return () => {
      gone = true
    }
  }, [asked])
  return unreadOf(fresh.map((bot) => ({ id: bot.id, key: botRefKey(bot) })), counts)
}
