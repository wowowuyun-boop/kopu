// 做好的文件放在聊天里的哪儿：做它的那一轮回答下面。用后台记下的准确位置，不靠认回答里的字。
import { inScratch, shownPages } from '../../../../shared/luma/handed-files'
import type { LumaChatFile } from '../../../../shared/luma/views'
import type { LumaRow } from './chat-rows'

type BotRow = Extract<LumaRow, { kind: 'bot' }>
const nameOf = (path: string): string => path.split(/[\\/]/).pop()?.toLowerCase() ?? ''
const same = (path: string): string => path.replaceAll('/', '\\').toLowerCase()
const isWhole = (path: string): boolean => /^(?:[A-Za-z]:[\\/]|[\\/])/.test(path)

/** `working`: the newest turn still runs, so what it made waits for its answer. */
export function placeFiles(
  rows: readonly LumaRow[],
  files: readonly LumaChatFile[],
  working: boolean,
  hasOlder: boolean
): LumaRow[] {
  const first = rows.find((row) => row.at !== null)?.at ?? null
  if (first === null) {
    return [...rows]
  }
  const placed = [...rows]
  const pages = new Set(rows.flatMap((row) => (row.kind === 'bot' ? shownPages(row.text) : [])))
  for (const { path, at } of files) {
    if ((hasOlder && at < first) || (inScratch(path) && pages.has(nameOf(path)))) {
      continue
    }
    const from = placed.findLastIndex((row) => row.kind === 'me' && row.at !== null && row.at <= at)
    const after = placed.findIndex((row, index) => index > from && row.kind === 'me')
    const till = after === -1 ? placed.length : after
    const running = working && after === -1
    const mine = placed.flatMap((row, index): { row: BotRow; index: number }[] => (index > from && index < till && row.kind === 'bot' ? [{ row, index }] : []))
    // The answer it came with: the last of the turn that was at it, else what was said just before.
    const spot = mine.find(({ row }) => row.last && (row.at ?? 0) >= at) ?? (running ? undefined : mine.at(-1))
    if (!spot && running) {
      continue
    }
    if (!spot) {
      const key = `files:${from === -1 ? '' : placed[from]!.key}`
      const message: BotRow['message'] = { id: key, role: 'assistant', blocks: [], timestamp: at, source: 'transcript' }
      placed.splice(till, 0, { kind: 'bot', key, at, message, text: '', images: [], files: [path], wrote: [path], last: true })
      continue
    }
    // Named in the words as well, the exact place stands for the name; under another answer of the turn, there it stays.
    const isIt = (other: string): boolean => same(other) === same(path) || (!isWhole(other) && nameOf(other) === nameOf(path))
    const there = mine.find(({ row }) => row.files.some(isIt)) ?? spot
    placed[there.index] = {
      ...there.row,
      files: [...there.row.files.filter((other) => !isIt(other)), path],
      wrote: [...there.row.wrote.filter((other) => !isIt(other)), path]
    }
  }
  return placed
}
