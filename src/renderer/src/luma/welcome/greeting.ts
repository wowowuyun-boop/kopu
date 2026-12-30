// What the first Bot says first, once, and what a new install remembers of having been opened before.
import { useSyncExternalStore } from 'react'

export const WELCOME = 'lumako.welcome'
/** The id of the Bot that still has its first line to say, until the owner's first message. */
const GREETING = 'lumako.greeting'
export const EXAMPLES = ['查一下同类产品，做张对比表', '看看我的下载文件夹，说说怎么整理', '建一个专门写方案的 Bot'] as const
/** A folder by the last two names of its path, as Windows shows them: 文档 › Lumako. */
export function folderWords(path: string): string {
  const names = path.split(/[\\/]+/).filter((name) => name && !/^[a-z]:$/i.test(name))
  return names.slice(-2).map((name) => (name === 'Documents' ? '文档' : name)).join(' › ') || path
}
const listeners = new Set<() => void>()
const tell = (): void => listeners.forEach((listener) => listener())
const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
export const greets = (botId: string): boolean => localStorage.getItem(GREETING) === botId
export const useGreets = (botId: string): boolean => useSyncExternalStore(subscribe, () => greets(botId))
export function greetFrom(botId: string): void {
  localStorage.setItem(GREETING, botId)
  tell()
}
export function greeted(): void {
  localStorage.removeItem(GREETING)
  tell()
}
