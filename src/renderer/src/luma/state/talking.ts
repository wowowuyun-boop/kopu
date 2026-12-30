// 哪个 Bot 正在往外说话：字还在出来的时候算，停下 0.7 秒就不算了。聊天告诉这里，左栏的头像照着点头。
import { useSyncExternalStore } from 'react'

const QUIET_MS = 700
const listeners = new Set<() => void>()
let talking: string | null = null
let timer = 0

function set(next: string | null): void {
  if (talking !== next) {
    talking = next
    listeners.forEach((listener) => listener())
  }
}

/** Some more of its words just came. */
export function heardFrom(botId: string): void {
  window.clearTimeout(timer)
  set(botId)
  timer = window.setTimeout(() => set(null), QUIET_MS)
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useTalking = (botId: string): boolean => useSyncExternalStore(subscribe, () => talking === botId)
