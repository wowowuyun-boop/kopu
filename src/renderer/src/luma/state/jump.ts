// 回到当时的聊天：打开那段聊天以后，滚到做出这个文件的那一刻。
import { useSyncExternalStore } from 'react'

export type LumaJump = { sessionId: string; at: number }
const listeners = new Set<() => void>()
let jump: LumaJump | null = null

export function setLumaJump(next: LumaJump | null): void {
  jump = next
  listeners.forEach((listener) => listener())
}
export const useLumaJump = (): LumaJump | null =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => jump
  )
