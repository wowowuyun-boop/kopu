// Bot 做给主人的文件：清单在后台，这里记着看到了哪一刻，功能栏上才知道要不要亮。
import { useEffect, useSyncExternalStore } from 'react'
import type { LumaMadeFile } from '../../../../shared/luma/views'
import { listMadeFiles } from '../backend/luma-calls'

const SEEN = 'luma.made.seen'
/** A chat's end comes as several changes; the files are looked for once they are over. */
const WAIT_MS = 1_500

type State = { files: readonly LumaMadeFile[] | null; seen: number; failed: boolean }
const listeners = new Set<() => void>()
let state: State = { files: null, seen: Number(localStorage.getItem(SEEN)) || 0, failed: false }

function set(next: Partial<State>): void {
  state = { ...state, ...next }
  listeners.forEach((listener) => listener())
}
const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function markSeen(at: number): void {
  if (at > state.seen) {
    localStorage.setItem(SEEN, String(at))
    set({ seen: at })
  }
}

export async function refreshMade(): Promise<void> {
  try {
    const files = await listMadeFiles()
    if (state.seen === 0) {
      // Met for the first time: what is already there is not news.
      markSeen(files[0]?.at ?? 1)
    }
    set({ files, failed: false })
  } catch (error) {
    console.error('[luma] made files could not be read', error)
    set({ failed: true })
  }
}

/** `changes`: anything that differs after a Bot did something. */
export function useMadeFilesNews(changes: unknown, looking: boolean): boolean {
  const { files, seen } = useSyncExternalStore(subscribe, () => state)
  useEffect(() => {
    const timer = window.setTimeout(() => void refreshMade(), WAIT_MS)
    return () => window.clearTimeout(timer)
  }, [changes])
  const newest = files?.[0]?.at ?? 0
  useEffect(() => {
    if (looking) {
      markSeen(newest)
    }
  }, [looking, newest])
  return newest > seen
}

export const useMadeFiles = (): State => useSyncExternalStore(subscribe, () => state)
