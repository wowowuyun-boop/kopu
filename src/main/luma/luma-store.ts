// Luma's own records: one JSON file each under <userData>/luma, written by this host alone, one change at a time.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isDefinitiveAbsence } from '../../shared/errors/definitive-filesystem-absence'
import { writeOwnerOnlyFileDurable } from '../filesystem/owner-only-durable-file-write'
import { getProfileUserDataPath } from '../orca-profiles/profile-storage-paths'

export const lumaFolder = (): string => join(getProfileUserDataPath(), 'luma')

export type LumaStore<T> = {
  read: () => Promise<T>
  /** Runs after every earlier change; what `change` throws leaves the file as it was. */
  update: <R>(change: (state: T) => R) => Promise<R>
  watch: (listener: () => void) => () => void
}

export function createLumaStore<T extends object>(
  name: string,
  empty: () => T,
  folder: () => string = lumaFolder
): LumaStore<T> {
  let state: T | null = null
  let tail: Promise<unknown> = Promise.resolve()
  const listeners = new Set<() => void>()
  const load = async (): Promise<T> => {
    if (state) {
      return state
    }
    let text: string | null = null
    try {
      text = await readFile(join(folder(), `${name}.json`), 'utf8')
    } catch (error) {
      if (!isDefinitiveAbsence(error)) {
        throw error
      }
    }
    // A file that can't be read is never written over.
    state = text === null ? empty() : { ...empty(), ...(JSON.parse(text) as T) }
    return state
  }
  const queued = <R>(step: () => Promise<R>): Promise<R> => {
    const run = tail.then(step)
    tail = run.catch(() => undefined)
    return run
  }
  return {
    read: () => queued(load),
    update: async (change) => {
      const result = await queued(async () => {
        const next = structuredClone(await load())
        const value = change(next)
        await writeOwnerOnlyFileDurable(join(folder(), `${name}.json`), JSON.stringify(next, null, 1))
        state = next
        return value
      })
      listeners.forEach((listener) => listener())
      return result
    },
    watch: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    }
  }
}

export class LumaError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message)
  }
}
