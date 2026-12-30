import { useSyncExternalStore } from 'react'
import type { LumaPlace } from '../open/open-actions'

/** The pictures being looked at large, over everything else. */
export type LumaPictures = { place: LumaPlace; paths: readonly string[]; at: number }

const listeners = new Set<() => void>()
let shown: LumaPictures | null = null

function set(next: LumaPictures | null): void {
  shown = next
  listeners.forEach((listener) => listener())
}

export const showLumaPictures = (place: LumaPlace, paths: readonly string[], at: number): void =>
  set({ place, paths, at })
export const closeLumaPictures = (): void => set(null)
export const readLumaPictures = (): LumaPictures | null => shown

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useLumaPictures = (): LumaPictures | null =>
  useSyncExternalStore(subscribe, readLumaPictures)
