// The name of the program Windows opens each kind of file with. Asked once per kind, and again when it may have changed.
import { useEffect, useSyncExternalStore } from 'react'
import { programFor } from '../backend/luma-calls'

const AGAIN_MS = 60_000
const names = new Map<string, string | null>()
const asked = new Map<string, number>()
const listeners = new Set<() => void>()
const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
const endOf = (path: string): string => /\.[^.\\/]+$/.exec(path)?.[0].toLowerCase() ?? ''

/** Null while it is not known, and when there is none. */
export function useDefaultProgram(path: string | undefined): string | null {
  const end = path ? endOf(path) : ''
  useEffect(() => {
    if (!end) {
      return
    }
    const ask = (): void => {
      if (Date.now() - (asked.get(end) ?? 0) < AGAIN_MS) {
        return
      }
      asked.set(end, Date.now())
      programFor(`x${end}`).then(
        (name) => {
          names.set(end, name)
          listeners.forEach((listener) => listener())
        },
        (error: unknown) => {
          asked.delete(end)
          console.warn('[luma] the program for a file is not known', error)
        }
      )
    }
    ask()
    window.addEventListener('focus', ask)
    return () => window.removeEventListener('focus', ask)
  }, [end])
  return useSyncExternalStore(subscribe, () => names.get(end) ?? null)
}
