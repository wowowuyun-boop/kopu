// 每段聊天里卡片点过什么、问话答了什么：后台存着，这里留一份给界面看。聊天和「今天」看的是同一份。
import { useCallback, useEffect, useSyncExternalStore } from 'react'
import type { LumaCardChange, LumaCardPicked, LumaChatCards } from '../../../../../shared/luma/views'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { changeLumaCard, useLumaCardFeed } from '../../backend/luma-calls'

const known = new Map<string, LumaChatCards>()
const listeners = new Set<() => void>()

/** One read before the last press can still arrive after it. */
export function isOlder(next: LumaChatCards, had: LumaChatCards | undefined): boolean {
  return (
    had !== undefined &&
    (next.decided.length < had.decided.length ||
      Object.entries(had.cards).some(([key, { rev }]) => (next.cards[key]?.rev ?? 0) < rev))
  )
}

function keep(sessionId: string, next: LumaChatCards): void {
  if (!isOlder(next, known.get(sessionId))) {
    known.set(sessionId, next)
    listeners.forEach((listener) => listener())
  }
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Null until it is known what was pressed: nothing may be pressed before that. */
export function useChatCards(target: RuntimeClientTarget, sessionId: string): LumaChatCards | null {
  const { value } = useLumaCardFeed(target, sessionId)
  useEffect(() => {
    if (value) {
      keep(sessionId, value)
    }
  }, [value, sessionId])
  return useSyncExternalStore(subscribe, useCallback(() => known.get(sessionId) ?? null, [sessionId]))
}

export async function changeCard(change: LumaCardChange): Promise<boolean> {
  const { done, now } = await changeLumaCard(change)
  keep(change.sessionId, now)
  return done
}

/** Presses on their way out, by chat and card. */
const going = new Set<string>()
export const isGoing = (sessionId: string, card: string): boolean => going.has(`${sessionId}\n${card}`)

/** Notes the press, then sends it. It goes out once; when it can't, the card is as it was before. */
export async function pickOnCard(
  at: { sessionId: string; card: string; rev: number },
  picked: LumaCardPicked,
  send: () => Promise<boolean>,
  change: (change: LumaCardChange) => Promise<boolean> = changeCard
): Promise<boolean> {
  const key = `${at.sessionId}\n${at.card}`
  if (going.has(key)) {
    return false
  }
  going.add(key)
  try {
    if (!(await change({ do: 'pick', ...at, picked }))) {
      return false
    }
    const sent = await send().catch(() => false)
    await change({ do: sent ? 'sent' : 'unsent', ...at, rev: at.rev + 1 })
    return sent
  } finally {
    going.delete(key)
  }
}

export const noteDecided = (sessionId: string, item: string, line: string, yes: boolean): void =>
  void changeCard({ do: 'decided', sessionId, item, line: line.slice(0, 1_000), yes, at: Date.now() }).catch((error: unknown) =>
    console.warn('[luma] an answer was given but not noted', error)
  )
