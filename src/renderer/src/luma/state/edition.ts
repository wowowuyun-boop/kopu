// Whether this package lets its user choose how to go online, and asks for a model of their own. The owner's does neither.
import { useSyncExternalStore } from 'react'

const KEY = 'lumako.picks-network'
const listeners = new Set<() => void>()
export const picksNetwork = (): boolean => typeof localStorage !== 'undefined' && localStorage.getItem(KEY) === 'yes'
export function notePicksNetwork(yes: boolean): void {
  if (yes !== picksNetwork()) {
    if (yes) {
      localStorage.setItem(KEY, 'yes')
    } else {
      localStorage.removeItem(KEY)
    }
    listeners.forEach((listener) => listener())
  }
}
const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
export const usePicksNetwork = (): boolean => useSyncExternalStore(subscribe, picksNetwork)
