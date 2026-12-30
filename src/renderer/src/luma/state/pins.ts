// 置顶区：Bot 现在就能放，功能页（看板、资料库）以后放同一份清单里。
import { useSyncExternalStore } from 'react'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'

export type LumaBotPin = { kind: 'bot'; hostId: ExecutionHostId; id: string }
export type LumaPagePin = { kind: 'page'; id: string }
export type LumaPin = LumaBotPin | LumaPagePin

export type LumaPins = {
  version: 1
  /** The main bot was pinned once by itself; unpinning it afterwards is the owner's choice. */
  seeded: boolean
  pins: readonly LumaPin[]
}

const KEY = 'luma.pins'
const EMPTY: LumaPins = { version: 1, seeded: false, pins: [] }

export const lumaPinKey = (pin: LumaPin): string =>
  pin.kind === 'bot' ? `bot|${pin.hostId}|${pin.id}` : `page|${pin.id}`

function readPin(value: unknown): LumaPin | null {
  if (typeof value !== 'object' || value === null || !('kind' in value) || !('id' in value)) {
    return null
  }
  const { kind, id } = value
  if (typeof id !== 'string' || !id) {
    return null
  }
  if (kind === 'page') {
    return { kind, id }
  }
  return kind === 'bot' && 'hostId' in value && typeof value.hostId === 'string' && value.hostId
    ? { kind, hostId: value.hostId as ExecutionHostId, id }
    : null
}

/** Anything unreadable is dropped entry by entry, so one bad pin never empties the whole area. */
export function parseLumaPins(raw: string | null): LumaPins {
  if (!raw) {
    return EMPTY
  }
  try {
    const saved: unknown = JSON.parse(raw)
    if (typeof saved !== 'object' || saved === null || !('pins' in saved)) {
      return EMPTY
    }
    const seen = new Set<string>()
    const pins = (Array.isArray(saved.pins) ? saved.pins : []).flatMap((entry: unknown) => {
      const pin = readPin(entry)
      if (!pin || seen.has(lumaPinKey(pin))) {
        return []
      }
      seen.add(lumaPinKey(pin))
      return [pin]
    })
    return { version: 1, seeded: 'seeded' in saved && saved.seeded === true, pins }
  } catch {
    return EMPTY
  }
}

/** Puts `pin` before `before` (the end when null), adding it when it is new. */
export function placeLumaPin(
  pins: readonly LumaPin[],
  pin: LumaPin,
  before: string | null
): LumaPin[] {
  const key = lumaPinKey(pin)
  if (before === key) {
    return [...pins]
  }
  const rest = pins.filter((entry) => lumaPinKey(entry) !== key)
  const at = before === null ? -1 : rest.findIndex((entry) => lumaPinKey(entry) === before)
  return at < 0 ? [...rest, pin] : [...rest.slice(0, at), pin, ...rest.slice(at)]
}

const listeners = new Set<() => void>()
let cached: { raw: string | null; value: LumaPins } | null = null

export function readLumaPins(): LumaPins {
  const raw = localStorage.getItem(KEY)
  if (!cached || cached.raw !== raw) {
    cached = { raw, value: parseLumaPins(raw) }
  }
  return cached.value
}

function write(next: LumaPins): void {
  localStorage.setItem(KEY, JSON.stringify(next))
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useLumaPins = (): LumaPins => useSyncExternalStore(subscribe, readLumaPins)

export function pinLuma(pin: LumaPin, before: string | null = null): void {
  const current = readLumaPins()
  write({ ...current, pins: placeLumaPin(current.pins, pin, before) })
}

export function unpinLuma(pin: LumaPin): void {
  const current = readLumaPins()
  const key = lumaPinKey(pin)
  write({ ...current, pins: current.pins.filter((entry) => lumaPinKey(entry) !== key) })
}

/** Pins the main bot first, once per profile. */
export function seedLumaPins(main: LumaBotPin): void {
  const current = readLumaPins()
  if (!current.seeded) {
    write({ ...current, seeded: true, pins: placeLumaPin(current.pins, main, pinKeyAt(current, 0)) })
  }
}

const pinKeyAt = (pins: LumaPins, index: number): string | null => {
  const pin = pins.pins[index]
  return pin ? lumaPinKey(pin) : null
}
