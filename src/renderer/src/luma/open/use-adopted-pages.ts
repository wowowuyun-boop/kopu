import { useEffect, useRef } from 'react'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { showLumaWebTab } from './open-actions'

/** Pages a bot opens for itself, or a page opens from a link, come into its area as they appear. */
export function useAdoptedPages(homes: readonly string[]): void {
  const tabs = useAppStoreKey('browserTabsByWorktree')
  const ready = useAppStoreKey('workspaceSessionReady')
  const known = useRef(new Map<string, ReadonlySet<string>>())
  useEffect(() => {
    if (!ready) {
      return
    }
    for (const home of homes) {
      const ids = new Set((tabs[home] ?? []).map((tab) => tab.id))
      // Pages left from the last run stay put away.
      const before = known.current.get(home) ?? ids
      known.current.set(home, ids)
      for (const id of ids) {
        if (!before.has(id)) {
          showLumaWebTab(home, id)
        }
      }
    }
  }, [tabs, homes, ready])
}
