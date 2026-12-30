// 同一个文件改了几次，聊天里只有最新那次是大卡，前面的收成一行。每条回话说自己带了哪些文件，这里定谁最新。
import { createContext, useCallback, useMemo, useState } from 'react'

type Told = ReadonlyMap<string, readonly string[]>

export type LumaNewest = {
  /** One reply says which files it really showed, by their full paths. */
  tell: (row: string, paths: readonly string[]) => void
  /** Whether a later reply handed over the same file again. */
  isOld: (row: string, path: string) => boolean
}

export const LumaNewestContext = createContext<LumaNewest | null>(null)
/** The reply a file card stands under. */
export const LumaRowContext = createContext<string>('')

/** The last row each file came with. `rows` runs from the oldest to the newest. */
export function newestRows(rows: readonly string[], told: Told): ReadonlyMap<string, string> {
  return new Map(rows.flatMap((row) => (told.get(row) ?? []).map((path): [string, string] => [path.toLowerCase(), row])))
}

export function useNewestFiles(rows: readonly { key: string }[]): LumaNewest {
  const [told, setTold] = useState<Told>(new Map())
  const tell = useCallback((row: string, paths: readonly string[]): void => {
    setTold((now) => (now.get(row)?.join('\n') === paths.join('\n') ? now : new Map(now).set(row, paths)))
  }, [])
  // The rows are new with every word that arrives; only their order counts here.
  const keys = rows.map(({ key }) => key).join('\n')
  return useMemo(() => {
    const newest = newestRows(keys.split('\n'), told)
    return {
      tell,
      isOld: (row, path) => (newest.get(path.toLowerCase()) ?? row) !== row
    }
  }, [keys, told, tell])
}
