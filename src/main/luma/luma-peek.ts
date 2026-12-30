// The first lines of a document or the first cells of a table, for its small picture on the page of everything
// made. Read here, from the file itself; nothing opens it and nothing leaves this computer.
import { open, readFile, stat } from 'node:fs/promises'
import { officeKind, readSlides, readWord, readWorkbook } from '../../shared/luma/files/read-file'
import { cellMark, textOfStart, textRows } from '../../shared/luma/files/text'
import type { LumaPeek } from '../../shared/luma/views'

const LINES = 12
const LINE_CHARS = 60
const ROWS = 7
const COLUMNS = 4
const CELL_CHARS = 30
const TEXT_BYTES = 16 * 1024
/** A larger office file only gets its icon. */
const PACKED_BYTES = 12 * 1024 * 1024
const KEPT = 400

function page(lines: readonly string[]): LumaPeek | null {
  const said = lines.map((line) => line.replace(/\s+/g, ' ').trim().slice(0, LINE_CHARS)).filter(Boolean).slice(0, LINES)
  return said.length > 0 ? { kind: 'page', lines: said } : null
}
function table(rows: readonly (readonly string[])[]): LumaPeek | null {
  const kept = rows.filter((row) => row.some((cell) => cell.trim())).slice(0, ROWS)
  const wide = Math.min(COLUMNS, Math.max(0, ...kept.map((row) => row.length)))
  return wide > 0
    ? { kind: 'table', rows: kept.map((row) => Array.from({ length: wide }, (_, at) => (row[at] ?? '').trim().slice(0, CELL_CHARS))) }
    : null
}

/** The same reading as the whole file gets when it is opened, of its first few rows or lines. */
export function officePeek(name: string, data: Uint8Array): LumaPeek | null {
  const kind = officeKind(name)
  if (kind === 'sheet') {
    const book = readWorkbook(data)
    const { rows } = book.read(book.first, { rows: ROWS * 3, cells: 2_000, columns: COLUMNS })
    return table(Array.from(rows, (row) => Array.from(row?.cells ?? [], (cell) => cell ?? '')))
  }
  if (kind === 'word') {
    return page(readWord(data).blocks.flatMap((block) => (block.is === 'text' ? [block.runs.map((run) => ('text' in run ? run.text : '')).join('')] : [])))
  }
  const first = kind === 'slides' ? readSlides(data, 1).slides[0] : undefined
  return page(first?.boxes.flatMap(({ lines }) => lines?.map(({ runs }) => runs.map(({ text }) => text).join('')) ?? []) ?? [])
}

const csvPeek = (text: string, path: string): LumaPeek | null => table(textRows(text, cellMark(text, path), ROWS + 1).rows)

async function start(path: string): Promise<string> {
  const file = await open(path, 'r')
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(TEXT_BYTES), 0, TEXT_BYTES, 0)
    return textOfStart(buffer.subarray(0, bytesRead), bytesRead < TEXT_BYTES) ?? ''
  } finally {
    await file.close()
  }
}

const known = new Map<string, LumaPeek | null>()

/** Null: nothing to show but its icon. */
export async function peekFile(path: string): Promise<LumaPeek | null> {
  try {
    const { mtimeMs, size } = await stat(path)
    const key = `${path}|${mtimeMs}|${size}`
    if (!known.has(key)) {
      if (known.size >= KEPT) {
        known.clear()
      }
      known.set(
        key,
        officeKind(path)
          ? size <= PACKED_BYTES ? officePeek(path, await readFile(path)) : null
          : /\.(csv|tsv)$/i.test(path)
            ? csvPeek(await start(path), path)
            : /\.(txt|text|md|markdown|srt|vtt|ics)$/i.test(path)
              ? page((await start(path)).split('\n').map((line) => line.replace(/^\s*(?:#{1,6}|[-*+>]|\d+\.)\s+|[*_`]{1,3}/g, '')))
              : null
      )
    }
    return known.get(key) ?? null
  } catch (error) {
    console.warn('[luma] a file could not be peeked into', error)
    return null
  }
}
