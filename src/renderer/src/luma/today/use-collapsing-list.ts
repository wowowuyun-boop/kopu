// 「今天」里某一行做完/消失时，先原地收起（约 240ms）再移出 DOM，避免下方内容突然上跳；随时可打断。
import { useEffect, useRef, useState } from 'react'
import { calm } from '../state/look'

export type CollapsingEntry<T> = {
  key: string
  item: T
  exiting: boolean
}

export const TODAY_COLLAPSE_MS = 240

/**
 * Keeps removed items briefly in `exiting: true` state so CSS can smoothly collapse their row height & opacity.
 * When `enabled` is false (panel closed or reduced motion), updates immediately without ghosts.
 */
export function useCollapsingList<T>(
  items: readonly T[],
  keyOf: (item: T) => string,
  enabled: boolean
): readonly CollapsingEntry<T>[] {
  const [entries, setEntries] = useState<CollapsingEntry<T>[]>(() =>
    items.map((item) => ({ key: keyOf(item), item, exiting: false }))
  )
  const timersRef = useRef(new Map<string, number>())
  const keyOfRef = useRef(keyOf)
  keyOfRef.current = keyOf

  useEffect(() => {
    const timers = timersRef.current
    const animate = enabled && !calm()
    const nextKeys = new Set(items.map((item) => keyOfRef.current(item)))

    if (!animate) {
      timers.forEach((id) => window.clearTimeout(id))
      timers.clear()
      setEntries(items.map((item) => ({ key: keyOfRef.current(item), item, exiting: false })))
      return
    }

    // Cancel exit timers for any key that came back.
    for (const key of nextKeys) {
      const pending = timers.get(key)
      if (pending !== undefined) {
        window.clearTimeout(pending)
        timers.delete(key)
      }
    }

    setEntries((prev) => {
      const nextByKey = new Map(items.map((item) => [keyOfRef.current(item), item]))
      const result: CollapsingEntry<T>[] = []
      const placed = new Set<string>()
      const newlyExiting: string[] = []

      // Preserve relative visual positions for surviving and exiting items.
      for (const entry of prev) {
        const fresh = nextByKey.get(entry.key)
        if (fresh !== undefined) {
          result.push({ key: entry.key, item: fresh, exiting: false })
          placed.add(entry.key)
        } else {
          result.push({ key: entry.key, item: entry.item, exiting: true })
          if (!entry.exiting) {
            newlyExiting.push(entry.key)
          }
        }
      }

      // Append any newly added items in their natural order.
      for (const item of items) {
        const key = keyOfRef.current(item)
        if (!placed.has(key)) {
          result.push({ key, item, exiting: false })
        }
      }

      for (const key of newlyExiting) {
        const existing = timers.get(key)
        if (existing !== undefined) {
          window.clearTimeout(existing)
        }
        const id = window.setTimeout(() => {
          timers.delete(key)
          setEntries((curr) => curr.filter((e) => !(e.key === key && e.exiting)))
        }, TODAY_COLLAPSE_MS)
        timers.set(key, id)
      }

      return result
    })
  }, [items, enabled])

  useEffect(() => {
    const timers = timersRef.current
    return () => {
      timers.forEach((id) => window.clearTimeout(id))
      timers.clear()
    }
  }, [])

  return entries
}
