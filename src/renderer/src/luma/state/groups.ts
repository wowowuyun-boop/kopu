// 分组：由后台记着，这里留一份给界面用。一个 Bot 最多在一组里。
import { useEffect, useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import type { LumaGroup, LumaGroupChange } from '../../../../shared/luma/views'
import { lumaGroupCalls } from '../backend/luma-calls'
import { lumaErrorWords } from '../bots/bot-actions'

type State = {
  groups: readonly LumaGroup[]
  /** The tab that is open; null is 「全部」. */
  open: string | null
}
const listeners = new Set<() => void>()
let state: State = { groups: [], open: null }

function set(next: Partial<State>): void {
  state = { ...state, ...next }
  if (state.open && !state.groups.some(({ id }) => id === state.open)) {
    state = { ...state, open: null }
  }
  listeners.forEach((listener) => listener())
}
const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

let asked = false
function load(): void {
  if (!asked) {
    asked = true
    lumaGroupCalls.list().then(
      (groups) => set({ groups }),
      (error: unknown) => {
        asked = false
        console.error('[luma] groups could not be read', error)
      }
    )
  }
}

export function useLumaGroups(): State {
  useEffect(load, [])
  return useSyncExternalStore(subscribe, () => state)
}

export const openGroup = (open: string | null): void => set({ open })

export const groupOf = (groups: readonly LumaGroup[], botId: string): LumaGroup | undefined =>
  groups.find(({ bots }) => bots.includes(botId))

/** Whether it was done; what went wrong is said here. */
export async function changeGroups(change: LumaGroupChange): Promise<boolean> {
  try {
    const had = new Set(state.groups.map(({ id }) => id))
    const groups = await lumaGroupCalls.change(change)
    const made = change.do === 'add' && !change.bot ? groups.find(({ id }) => !had.has(id)) : undefined
    set({ groups, ...(made ? { open: made.id } : {}) })
    return true
  } catch (error) {
    toast.error(lumaErrorWords(error))
    return false
  }
}

export async function placeInGroup(bot: { id: string; name: string }, group: LumaGroup | null): Promise<void> {
  if (await changeGroups({ do: 'place', bot: bot.id, group: group?.id ?? null })) {
    toast.success(group ? `${bot.name}已移至「${group.name}」` : `${bot.name}已移出分组，可在「全部」中查看`)
  }
}
