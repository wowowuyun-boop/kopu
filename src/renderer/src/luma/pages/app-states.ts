// 「更多应用」里哪些已连接：要联网问一次，所以「连接」页和对话里的卡片共用同一份结果，回到窗口时再问。
import { useEffect, useSyncExternalStore } from 'react'
import type { AppReply, AppSlug } from '../../../../shared/luma/composio'

type States = AppReply['states']
let known: { hubId: string; states: States } | null = null
const listeners = new Set<() => void>()

function keep(hubId: string, states: States): void {
  known = { hubId, states }
  listeners.forEach((listener) => listener())
}

async function ask(hubId: string): Promise<void> {
  const reply = await window.api?.lumaApps?.({ kind: 'status', id: hubId }).catch(() => undefined)
  // Without an answer what was known stays; nothing known yet becomes "nobody can say".
  const states = reply?.states ?? (known?.hubId === hubId ? known.states : undefined) ?? {}
  keep(hubId, states)
}

export function noteAppConnected(hubId: string, app: AppSlug): void {
  keep(hubId, { ...(known?.hubId === hubId ? known.states : {}), [app]: true })
}

/** Undefined while asking for the first time; an app missing from it could not be told. */
export function useAppStates(hubId: string | undefined, paused = false): States {
  const now = useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => known
  )
  useEffect(() => {
    if (!hubId || paused) {
      return
    }
    const look = (): void => void ask(hubId)
    look()
    window.addEventListener('focus', look)
    return () => window.removeEventListener('focus', look)
  }, [hubId, paused])
  return hubId && now?.hubId === hubId ? now.states : undefined
}
