// 新建 Bot 的默认模型；没选就是自动，跟账号自己的默认走。
import { useSyncExternalStore } from 'react'
import type { BotAgent } from '../../../../shared/bot-types'

const KEY = 'luma.models'
type Usual = Partial<Record<BotAgent, string>>
const listeners = new Set<() => void>()

function load(): Usual {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    return typeof saved === 'object' && saved !== null
      ? (Object.fromEntries(
          Object.entries(saved).filter(([, model]) => typeof model === 'string' && model)
        ) as Usual)
      : {}
  } catch {
    return {}
  }
}

let usual = load()

export function setUsualModel(agent: BotAgent, model: string | undefined): void {
  const { [agent]: _old, ...rest } = usual
  usual = model ? { ...rest, [agent]: model } : rest
  localStorage.setItem(KEY, JSON.stringify(usual))
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useUsualModels = (): Usual => useSyncExternalStore(subscribe, () => usual)
