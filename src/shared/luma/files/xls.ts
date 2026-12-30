// Workbooks as Excel wrote them before 2007 (BIFF8), kept inside a small file system of their own.
import { builtInFormat, formatNumber, formatWords } from './cell-format'
import { LumaFileTrouble } from './file-trouble'
import { cellWords, endRows, paletteColor, SHEET_LIMITS, wordColor, type Sheet, type SheetLook, type SheetRow, type Workbook } from './sheets'

export const isOldOffice = (bytes: Uint8Array): boolean => bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0

/** The streams of an old office file, by name. Every chain is followed at most as far as the file is long. */
export class OldOfficeFile {
  private readonly data: DataView
  private readonly sector: number
  private readonly small: number
  private readonly next: number[] = []
  private readonly nextSmall: number[] = []
  private readonly streams = new Map<string, { start: number; size: number }>()
  private readonly pool: Uint8Array
  private readonly cutoff: number

  constructor(private readonly bytes: Uint8Array) {
    if (!isOldOffice(bytes) || bytes.length < 512) {
      throw new LumaFileTrouble('broken')
    }
    this.data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    this.sector = 1 << this.data.getUint16(30, true)
    this.small = 1 << this.data.getUint16(32, true)
    this.cutoff = this.data.getUint32(56, true)
    if (this.sector < 128 || this.sector > 4096 || this.small < 16 || this.small > this.sector) {
      throw new LumaFileTrouble('broken')
    }
    const tables: number[] = []
    for (let at = 76; at < 512; at += 4) {
      tables.push(this.data.getUint32(at, true))
    }
    const each = this.sector / 4
    let more = this.data.getUint32(68, true)
    for (let turns = 0; more < 0xfffffff0 && turns < 10_000; turns += 1) {
      const base = this.place(more)
      for (let at = 0; at < each - 1; at += 1) {
        tables.push(this.word(base + at * 4))
      }
      more = this.word(base + (each - 1) * 4)
    }
    for (const table of tables) {
      if (table < 0xfffffff0) {
        const base = this.place(table)
        for (let at = 0; at < each; at += 1) {
          this.next.push(this.word(base + at * 4))
        }
      }
    }
    const list = this.chain(this.data.getUint32(48, true), bytes.length)
    const names = new DataView(list.buffer, list.byteOffset, list.byteLength)
    let root = { start: 0xfffffffe, size: 0 }
    for (let at = 0; at + 128 <= list.length; at += 128) {
      const length = names.getUint16(at + 64, true)
      const kind = list[at + 66]
      const entry = { start: names.getUint32(at + 116, true), size: names.getUint32(at + 120, true) }
      if (kind === 5) {
        root = entry
      } else if (kind === 2 && length >= 2 && length <= 64) {
        this.streams.set(new TextDecoder('utf-16le').decode(list.subarray(at, at + length - 2)).toLowerCase(), entry)
      }
    }
    const smallTable = this.chain(this.data.getUint32(60, true), bytes.length)
    const smallView = new DataView(smallTable.buffer, smallTable.byteOffset, smallTable.byteLength)
    for (let at = 0; at + 4 <= smallTable.length; at += 4) {
      this.nextSmall.push(smallView.getUint32(at, true))
    }
    this.pool = this.chain(root.start, root.size)
  }

  has(name: string): boolean {
    return this.streams.has(name.toLowerCase())
  }

  read(name: string): Uint8Array | null {
    const entry = this.streams.get(name.toLowerCase())
    if (!entry) {
      return null
    }
    return entry.size < this.cutoff ? this.follow(entry.start, entry.size, this.small, this.nextSmall, this.pool, 0) : this.chain(entry.start, entry.size)
  }

  private place(sector: number): number {
    return (sector + 1) * this.sector
  }
  private word(at: number): number {
    return at + 4 <= this.bytes.length ? this.data.getUint32(at, true) : 0xffffffff
  }
  private chain(start: number, size: number): Uint8Array {
    return this.follow(start, size, this.sector, this.next, this.bytes, this.sector)
  }
  private follow(start: number, size: number, step: number, next: readonly number[], from: Uint8Array, base: number): Uint8Array {
    const pieces: Uint8Array[] = []
    let length = 0
    for (let at = start, turns = 0; at < 0xfffffff0 && length < size && turns <= from.length / step; turns += 1) {
      const piece = from.subarray(base + at * step, base + (at + 1) * step)
      if (piece.length === 0) {
        break
      }
      pieces.push(piece)
      length += piece.length
      at = next[at] ?? 0xffffffff
    }
    const whole = new Uint8Array(length)
    let at = 0
    for (const piece of pieces) {
      whole.set(piece, at)
      at += piece.length
    }
    return whole.subarray(0, Math.min(length, size))
  }
}

type Entry = { kind: number; data: Uint8Array; view: DataView }
const CONTINUE = 0x3c

function entryAt(stream: Uint8Array, view: DataView, at: number): Entry | null {
  if (at + 4 > stream.length) {
    return null
  }
  const length = view.getUint16(at + 2, true)
  const data = stream.subarray(at + 4, at + 4 + length)
  return { kind: view.getUint16(at, true), data, view: new DataView(data.buffer, data.byteOffset, data.byteLength) }
}

/** Reads on over the ends of records: words may begin in one and end in the next, which says again how they are written. */
class LongRecord {
  private part = 0
  private at = 0
  constructor(private readonly parts: readonly Uint8Array[]) {}

  get over(): boolean {
    return this.part >= this.parts.length || (this.part === this.parts.length - 1 && this.at >= this.parts[this.part]!.length)
  }
  private byte(): number {
    while (this.part < this.parts.length && this.at >= this.parts[this.part]!.length) {
      this.part += 1
      this.at = 0
    }
    const value = this.parts[this.part]?.[this.at] ?? 0
    this.at += 1
    return value
  }
  short(): number {
    return this.byte() | (this.byte() << 8)
  }
  long(): number {
    return (this.short() | (this.short() << 16)) >>> 0
  }
  words(): string {
    const count = this.short()
    const flags = this.byte()
    const runs = flags & 8 ? this.short() : 0
    const extra = flags & 4 ? this.long() : 0
    let wide = (flags & 1) !== 0
    let text = ''
    for (let done = 0; done < count && this.part < this.parts.length; done += 1) {
      if (this.at >= this.parts[this.part]!.length) {
        this.part += 1
        this.at = 0
        wide = (this.byte() & 1) !== 0
      }
      const code = wide ? this.short() : this.byte()
      if (text.length < 2_001) {
        text += String.fromCharCode(code)
      }
    }
    this.skip(runs * 4 + extra)
    return text
  }
  private skip(count: number): void {
    let left = count
    while (left > 0 && this.part < this.parts.length) {
      const here = this.parts[this.part]!.length - this.at
      if (left < here) {
        this.at += left
        return
      }
      left -= here
      this.part += 1
      this.at = 0
    }
  }
}

function shortWords(data: Uint8Array, from: number, count: number): string {
  const wide = ((data[from] ?? 0) & 1) !== 0
  const bytes = data.subarray(from + 1, from + 1 + count * (wide ? 2 : 1))
  return wide ? new TextDecoder('utf-16le').decode(bytes) : Array.from(bytes, (byte) => String.fromCharCode(byte)).join('')
}

/** A number squeezed into four bytes. */
function squeezed(value: number): number {
  const data = new DataView(new ArrayBuffer(8))
  data.setUint32(4, value & 0xfffffffc, true)
  const number = value & 2 ? value >> 2 : data.getFloat64(0, true)
  return value & 1 ? number / 100 : number
}

const ERRORS: Record<number, string> = { 0: '#NULL!', 7: '#DIV/0!', 15: '#VALUE!', 23: '#REF!', 29: '#NAME?', 36: '#NUM!', 42: '#N/A' }

export function openXls(bytes: Uint8Array): Workbook {
  const file = new OldOfficeFile(bytes)
  const stream = file.read('Workbook')
  if (!stream) {
    // The one before, from 1995, is another format altogether.
    throw new LumaFileTrouble(file.has('EncryptedPackage') ? 'locked' : file.has('Book') ? 'unknown' : 'broken')
  }
  const view = new DataView(stream.buffer, stream.byteOffset, stream.byteLength)
  const sheets: { name: string; at: number; hidden: boolean }[] = []
  const formats = new Map<number, string>()
  const fonts: SheetLook[] = []
  const palette = new Map<number, string>()
  const styles: { format: number; font: number; side: number; wrap: boolean; fill: number }[] = []
  let words: string[] = []
  let from1904 = false
  let first = 0
  const color = (at: number): string | undefined => palette.get(at) ?? (at >= 64 ? undefined : paletteColor(at))
  const fontColors: number[] = []
  for (let at = 0; ; ) {
    const entry = entryAt(stream, view, at)
    if (!entry) {
      break
    }
    at += 4 + entry.data.length
    const { kind, data, view: read } = entry
    if (kind === 0x0a) {
      break
    }
    if (kind === 0x2f) {
      throw new LumaFileTrouble('locked')
    }
    if (kind === 0x809 && data.length >= 2 && read.getUint16(0, true) !== 0x0600) {
      throw new LumaFileTrouble('unknown')
    }
    if (kind === 0x85 && data.length >= 8 && data[5] === 0) {
      sheets.push({ at: read.getUint32(0, true), hidden: (data[4]! & 3) !== 0, name: shortWords(data, 7, data[6]!) })
    } else if (kind === 0x22) {
      from1904 = data[0] === 1
    } else if (kind === 0x3d && data.length >= 12) {
      first = read.getUint16(10, true)
    } else if (kind === 0x41e && data.length >= 5) {
      formats.set(read.getUint16(0, true), shortWords(data, 4, read.getUint16(2, true)))
    } else if (kind === 0x31 && data.length >= 8) {
      const flags = read.getUint16(2, true)
      fonts.push({ ...(read.getUint16(6, true) >= 600 ? { bold: true } : {}), ...(flags & 2 ? { italic: true } : {}), ...(flags & 8 ? { strike: true } : {}) })
      fontColors.push(read.getUint16(4, true))
      if (fonts.length === 4) {
        // Nobody uses the fifth: counting skips it.
        fonts.push({})
        fontColors.push(0x7fff)
      }
    } else if (kind === 0x92) {
      for (let one = 0; one < read.getUint16(0, true) && 6 + one * 4 <= data.length; one += 1) {
        palette.set(8 + one, `#${[0, 1, 2].map((part) => (data[2 + one * 4 + part] ?? 0).toString(16).padStart(2, '0')).join('')}`)
      }
    } else if (kind === 0xe0 && data.length >= 20) {
      styles.push({
        font: read.getUint16(0, true),
        format: read.getUint16(2, true),
        side: data[6]! & 7,
        wrap: (data[6]! & 8) !== 0,
        fill: read.getUint32(14, true) >>> 26 === 1 ? read.getUint16(18, true) & 0x7f : 64
      })
    } else if (kind === 0xfc) {
      const parts = [data.subarray(8)]
      for (let more = entryAt(stream, view, at); more?.kind === CONTINUE; more = entryAt(stream, view, at)) {
        parts.push(more.data)
        at += 4 + more.data.length
      }
      const reader = new LongRecord(parts)
      const count = data.length >= 8 ? read.getUint32(4, true) : 0
      words = []
      while (words.length < count && !reader.over) {
        words.push(cellWords(reader.words()))
      }
    }
  }
  const visible = sheets.filter(({ hidden }) => !hidden)
  const listed = visible.length > 0 ? visible : sheets
  if (listed.length === 0) {
    throw new LumaFileTrouble('broken')
  }
  const looks = styles.map(({ font, side, wrap, fill }): SheetLook => {
    const ink = wordColor(color(fontColors[font] ?? 0x7fff))
    const paper = color(fill)
    return {
      ...fonts[font],
      ...(ink ? { color: ink } : {}),
      ...(paper && !/^#f{6}$/i.test(paper) ? { fill: paper } : {}),
      ...(side === 1 ? { side: 'left' } : side === 2 || side === 6 ? { side: 'center' } : side === 3 ? { side: 'right' } : {}),
      ...(wrap ? { wrap: true } : {})
    }
  })
  const codeOf = (style: number): string => {
    const id = styles[style]?.format ?? 0
    return formats.get(id) ?? builtInFormat(id)
  }
  return {
    names: listed.map(({ name }) => name),
    first: Math.max(0, listed.indexOf(sheets[first]!)),
    read: (which, most = SHEET_LIMITS) => {
      const own = [...looks]
      const made = new Map<string, number>()
      const lookOf = (style: number, side?: 'right' | 'center', ink?: string): number | undefined => {
        const base = own[style]
        if (!ink && (!side || base?.side)) {
          return base && Object.keys(base).length > 0 ? style : undefined
        }
        const key = `${style} ${side ?? ''} ${ink ?? ''}`
        if (!made.has(key)) {
          made.set(key, own.length)
          own.push({ ...(side ? { side } : {}), ...base, ...(ink ? { color: ink } : {}) })
        }
        return made.get(key)
      }
      const sheet: Sheet = { rows: [], columns: 0, total: 0, widths: {}, merges: [], looks: own }
      let cells = 0
      const put = (row: number, column: number, style: number, text: string, side?: 'right' | 'center', ink?: string): void => {
        if (text) {
          sheet.total = Math.max(sheet.total, row + 1)
        }
        if (row >= most.rows || column >= most.columns || cells >= most.cells) {
          return
        }
        const at: SheetRow = (sheet.rows[row] ??= { cells: [], looks: [] })
        const look = lookOf(style, side, ink)
        if (text) {
          at.cells[column] = text
          cells += 1
        }
        if (look !== undefined) {
          at.looks[column] = look
        }
        if (text || (look !== undefined && own[look]!.fill)) {
          sheet.columns = Math.max(sheet.columns, column + 1)
        }
      }
      const number = (row: number, column: number, style: number, value: number): void => {
        const { text, color: ink } = formatNumber(value, codeOf(style), from1904)
        put(row, column, style, text, 'right', ink)
      }
      let awaiting: { row: number; column: number; style: number } | null = null
      let depth = 0
      for (let at = listed[which]?.at ?? stream.length; ; ) {
        const entry = entryAt(stream, view, at)
        if (!entry) {
          break
        }
        at += 4 + entry.data.length
        const { kind, data, view: read } = entry
        if (kind === 0x809) {
          depth += 1
          continue
        }
        if (kind === 0x0a) {
          depth -= 1
          if (depth <= 0) {
            break
          }
          continue
        }
        // A chart drawn on the sheet is a sheet of its own inside it.
        if (depth > 1) {
          continue
        }
        if (kind === 0x7d && data.length >= 10) {
          const width = read.getUint16(8, true) & 1 ? 0 : Math.round((read.getUint16(4, true) / 256) * 7 + 5)
          for (let column = read.getUint16(0, true); column <= Math.min(read.getUint16(2, true), most.columns); column += 1) {
            sheet.widths[column] = Math.min(width, 900)
          }
          continue
        }
        if (kind === 0xe5 && data.length >= 2) {
          for (let one = 0; one < read.getUint16(0, true) && 10 + one * 8 <= data.length; one += 1) {
            const [top, bottom, left, right] = [0, 2, 4, 6].map((part) => read.getUint16(2 + one * 8 + part, true)) as [number, number, number, number]
            if (top < most.rows && left < most.columns) {
              sheet.merges.push({ top, bottom, left, right })
              sheet.columns = Math.max(sheet.columns, Math.min(right + 1, sheet.columns + 50))
            }
          }
          continue
        }
        if (kind === 0x207 && awaiting && data.length >= 3) {
          put(awaiting.row, awaiting.column, awaiting.style, cellWords(formatWords(shortWords(data, 2, read.getUint16(0, true)), codeOf(awaiting.style))))
          awaiting = null
          continue
        }
        if (data.length < 6 || ![0x208, 0xfd, 0x203, 0x27e, 0xbd, 0xbe, 0x201, 0x205, 0x06, 0x204].includes(kind)) {
          continue
        }
        const row = read.getUint16(0, true)
        const column = read.getUint16(2, true)
        const style = read.getUint16(4, true)
        if (kind === 0x208) {
          const height = read.getUint16(6, true)
          const flags = data.length >= 14 ? read.getUint16(12, true) : 0
          if (row < most.rows && (flags & 0x20 || !(height & 0x8000))) {
            const found: SheetRow = (sheet.rows[row] ??= { cells: [], looks: [] })
            found.height = flags & 0x20 ? 0 : Math.round(((height & 0x7fff) / 20) * (4 / 3))
          }
        } else if (kind === 0xfd && data.length >= 10) {
          put(row, column, style, formatWords(words[read.getUint32(6, true)] ?? '', codeOf(style)))
        } else if (kind === 0x203 && data.length >= 14) {
          number(row, column, style, read.getFloat64(6, true))
        } else if (kind === 0x27e && data.length >= 10) {
          number(row, column, style, squeezed(read.getInt32(6, true)))
        } else if (kind === 0xbd) {
          for (let one = 0; 4 + (one + 1) * 6 + 2 <= data.length; one += 1) {
            number(row, column + one, read.getUint16(4 + one * 6, true), squeezed(read.getInt32(6 + one * 6, true)))
          }
        } else if (kind === 0xbe) {
          for (let one = 0; 4 + (one + 1) * 2 + 2 <= data.length; one += 1) {
            put(row, column + one, read.getUint16(4 + one * 2, true), '')
          }
        } else if (kind === 0x201) {
          put(row, column, style, '')
        } else if (kind === 0x204 && data.length >= 9) {
          put(row, column, style, cellWords(shortWords(data, 8, read.getUint16(6, true))))
        } else if (kind === 0x205 && data.length >= 8) {
          put(row, column, style, data[7] ? (ERRORS[data[6]!] ?? '#N/A') : data[6] ? 'TRUE' : 'FALSE', 'center')
        } else if (kind === 0x06 && data.length >= 14) {
          // What the formula last came to; the formula itself is left alone.
          if (read.getUint16(12, true) !== 0xffff) {
            number(row, column, style, read.getFloat64(6, true))
          } else if (data[6] === 0) {
            awaiting = { row, column, style }
          } else if (data[6] === 1 || data[6] === 2) {
            put(row, column, style, data[6] === 2 ? (ERRORS[data[8]!] ?? '#N/A') : data[8] ? 'TRUE' : 'FALSE', 'center')
          }
        }
      }
      endRows(sheet, most)
      return sheet
    }
  }
}
