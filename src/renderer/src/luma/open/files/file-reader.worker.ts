// Reads one office or table file away from the window, so a large or strange one never holds it up. It has the bytes and
// nothing else: it opens no other file, fetches nothing and runs nothing it finds.
import { LumaFileTrouble, type LumaFileTroubleKind } from '../../../../../shared/luma/files/file-trouble'
import { officeKind, readSlides, readWord, readWorkbook } from '../../../../../shared/luma/files/read-file'
import { SHEET_LIMITS, sheetOfText, type Sheet, type Workbook } from '../../../../../shared/luma/files/sheets'
import type { Slides } from '../../../../../shared/luma/files/slides'
import { cellMark, textOf, textRows } from '../../../../../shared/luma/files/text'
import type { WordText } from '../../../../../shared/luma/files/word'

export type LumaReadAsk = { open: ArrayBuffer; path: string } | { sheet: number }
export type LumaReadAnswer =
  | { is: 'book'; names: string[]; at: number; sheet: Sheet }
  | { is: 'sheet'; at: number; sheet: Sheet }
  | { is: 'word'; word: WordText }
  | { is: 'slides'; slides: Slides }
  | { is: 'trouble'; kind: LumaFileTroubleKind; at?: number }

let book: Workbook | null = null

function textBook(bytes: Uint8Array, path: string): Workbook {
  const text = textOf(bytes)
  if (text === null) {
    throw new LumaFileTrouble('broken')
  }
  const { rows, total } = textRows(text, cellMark(text, path), SHEET_LIMITS.rows)
  if (!text.trim()) {
    throw new LumaFileTrouble('empty')
  }
  return { names: [''], first: 0, read: () => sheetOfText(rows, total) }
}

function answer(ask: LumaReadAsk): LumaReadAnswer {
  if ('sheet' in ask) {
    return { is: 'sheet', at: ask.sheet, sheet: book!.read(ask.sheet) }
  }
  const bytes = new Uint8Array(ask.open)
  const kind = officeKind(ask.path)
  if (kind === 'word') {
    return { is: 'word', word: readWord(bytes) }
  }
  if (kind === 'slides') {
    return { is: 'slides', slides: readSlides(bytes) }
  }
  if (bytes.length === 0) {
    throw new LumaFileTrouble('empty')
  }
  book = kind === 'sheet' ? readWorkbook(bytes) : textBook(bytes, ask.path)
  return { is: 'book', names: book.names, at: book.first, sheet: book.read(book.first) }
}

self.onmessage = ({ data }: MessageEvent<LumaReadAsk>): void => {
  let said: LumaReadAnswer
  try {
    said = answer(data)
  } catch (error) {
    // Anything unforeseen in a file is a damaged file, to the owner.
    said = { is: 'trouble', kind: error instanceof LumaFileTrouble ? error.kind : 'broken', ...('sheet' in data ? { at: data.sheet } : {}) }
  }
  self.postMessage(said)
}
