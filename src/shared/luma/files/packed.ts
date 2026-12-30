// What is inside a zip, read from its own list at the end; office files are zips too. Nothing is ever written out, and a
// part is only unpacked up to a size that was decided before, whatever the file claims.
import { Inflate } from 'fflate'
import { LumaFileTrouble } from './file-trouble'

export type PackedEntry = {
  name: string
  folder: boolean
  /** Unpacked, as the file claims. */
  size: number
  /** As it lies in the file. */
  packed: number
  /** When it was last changed, as the packer's clock said; null when it did not say. */
  at: string | null
  locked: boolean
  method: number
  start: number
}

const TAIL = 65_557
/** Of one part, and of all parts read from one file. */
const PART_BYTES = 200 * 1024 * 1024
const FILE_BYTES = 600 * 1024 * 1024
export const ENTRIES_MOST = 5_000

const view = (bytes: Uint8Array): DataView => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
const big = (data: DataView, at: number): number => Number(data.getBigUint64(at, true))

/** Where the list of entries is, from the file's last bytes. `from`: where in the file those begin. */
export function packedListAt(tail: Uint8Array, from: number): { start: number; length: number; count: number; far?: number } {
  const data = view(tail)
  for (let at = tail.length - 22; at >= 0; at -= 1) {
    if (data.getUint32(at, true) !== 0x06054b50) {
      continue
    }
    const found = { count: data.getUint16(at + 10, true), length: data.getUint32(at + 12, true), start: data.getUint32(at + 16, true) }
    if (found.count === 0xffff || found.start === 0xffffffff || found.length === 0xffffffff) {
      // A very large archive keeps the real numbers a little before.
      if (at < 20 || data.getUint32(at - 20, true) !== 0x07064b50) {
        throw new LumaFileTrouble('broken')
      }
      const record = big(data, at - 12) - from
      if (record < 0 || record + 56 > tail.length || data.getUint32(record, true) !== 0x06064b50) {
        throw new LumaFileTrouble('broken')
      }
      return { count: big(data, record + 32), length: big(data, record + 40), start: big(data, record + 48) }
    }
    return found
  }
  throw new LumaFileTrouble('broken')
}

function nameOf(bytes: Uint8Array, unicode: boolean): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    // Chinese Windows packs names in its own encoding and does not say so.
    return new TextDecoder(unicode ? 'utf-8' : 'gb18030').decode(bytes)
  }
}

export function packedEntries(list: Uint8Array, most = ENTRIES_MOST): PackedEntry[] {
  const data = view(list)
  const entries: PackedEntry[] = []
  let at = 0
  while (at + 46 <= list.length && entries.length < most && data.getUint32(at, true) === 0x02014b50) {
    const flags = data.getUint16(at + 8, true)
    const time = data.getUint16(at + 12, true)
    const day = data.getUint16(at + 14, true)
    const nameLength = data.getUint16(at + 28, true)
    const extraLength = data.getUint16(at + 30, true)
    let packed = data.getUint32(at + 20, true)
    let size = data.getUint32(at + 24, true)
    let start = data.getUint32(at + 42, true)
    const name = nameOf(list.subarray(at + 46, at + 46 + nameLength), (flags & 0x800) !== 0)
    const extraEnd = Math.min(list.length, at + 46 + nameLength + extraLength)
    for (let extra = at + 46 + nameLength; extra + 4 <= extraEnd; ) {
      const length = data.getUint16(extra + 2, true)
      if (data.getUint16(extra, true) === 1) {
        let value = extra + 4
        const next = (now: number): number => {
          if (now !== 0xffffffff || value + 8 > extraEnd) {
            return now
          }
          value += 8
          return big(data, value - 8)
        }
        size = next(size)
        packed = next(packed)
        start = next(start)
      }
      extra += 4 + length
    }
    const two = (value: number): string => String(value).padStart(2, '0')
    entries.push({
      name: name.replaceAll('\\', '/'),
      folder: /[\\/]$/.test(name),
      size,
      packed,
      at: day ? `${(day >> 9) + 1980}-${two((day >> 5) & 15)}-${two(day & 31)} ${two(time >> 11)}:${two((time >> 5) & 63)}` : null,
      locked: (flags & 1) !== 0,
      method: data.getUint16(at + 10, true),
      start
    })
    at += 46 + nameLength + extraLength + data.getUint16(at + 32, true)
  }
  return entries
}

/** The list alone, for an archive of any size: only its end is read. */
export async function listPacked(
  read: (offset: number, length: number) => Promise<Uint8Array>,
  size: number
): Promise<{ entries: PackedEntry[]; count: number }> {
  const from = Math.max(0, size - TAIL - 76)
  const { start, length, count } = packedListAt(await read(from, size - from), from)
  if (start < 0 || length < 0 || start + length > size) {
    throw new LumaFileTrouble('broken')
  }
  const entries = packedEntries(await read(start, Math.min(length, 8 * 1024 * 1024)))
  if (count > 0 && entries.length === 0) {
    throw new LumaFileTrouble('broken')
  }
  return { entries, count: Math.max(count, entries.length) }
}

/** An office file's parts, by name. */
export class PackedFile {
  private readonly entries = new Map<string, PackedEntry>()
  private left: number

  constructor(
    private readonly bytes: Uint8Array,
    { most = FILE_BYTES }: { most?: number } = {}
  ) {
    this.left = most
    const from = Math.max(0, bytes.length - TAIL - 76)
    const { start, length } = packedListAt(bytes.subarray(from), from)
    for (const entry of packedEntries(bytes.subarray(start, start + length), 20_000)) {
      this.entries.set(entry.name.replace(/^\/+/, '').toLowerCase(), entry)
    }
  }

  has(name: string): boolean {
    return this.entries.has(name.toLowerCase())
  }

  names(): string[] {
    return [...this.entries.values()].map(({ name }) => name)
  }

  /** Unpacks a part piece by piece; `false` from `onPiece` is enough. */
  pieces(name: string, onPiece: (piece: Uint8Array) => boolean | void, most = PART_BYTES): boolean {
    const entry = this.entries.get(name.toLowerCase())
    if (!entry) {
      return false
    }
    if (entry.locked) {
      throw new LumaFileTrouble('locked')
    }
    const data = view(this.bytes)
    if (entry.start + 30 > this.bytes.length || data.getUint32(entry.start, true) !== 0x04034b50) {
      throw new LumaFileTrouble('broken')
    }
    const from = entry.start + 30 + data.getUint16(entry.start + 26, true) + data.getUint16(entry.start + 28, true)
    const packed = this.bytes.subarray(from, from + entry.packed)
    let given = 0
    let enough = false
    const give = (piece: Uint8Array): void => {
      // What really comes out counts, not what the list says.
      given += piece.length
      this.left -= piece.length
      if (given > most || this.left < 0) {
        throw new LumaFileTrouble('huge')
      }
      enough ||= onPiece(piece) === false
    }
    if (entry.method === 0) {
      give(packed)
      return true
    }
    if (entry.method !== 8) {
      throw new LumaFileTrouble('broken')
    }
    const inflate = new Inflate(give)
    const STEP = 32 * 1024
    try {
      for (let at = 0; at < packed.length && !enough; at += STEP) {
        inflate.push(packed.subarray(at, at + STEP), at + STEP >= packed.length)
      }
    } catch (error) {
      throw error instanceof LumaFileTrouble ? error : new LumaFileTrouble('broken')
    }
    return true
  }

  /** A whole part; null when the file has none of that name. */
  read(name: string, most?: number): Uint8Array | null {
    const found: Uint8Array[] = []
    if (!this.pieces(name, (piece) => void found.push(piece.slice()), most)) {
      return null
    }
    const whole = new Uint8Array(found.reduce((sum, { length }) => sum + length, 0))
    let at = 0
    for (const piece of found) {
      whole.set(piece, at)
      at += piece.length
    }
    return whole
  }

  text(name: string, most?: number): string {
    const bytes = this.read(name, most)
    if (!bytes) {
      return ''
    }
    // A few programs write the parts in UTF-16.
    const wide = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8'
    return new TextDecoder(wide).decode(bytes)
  }
}

/** Where a part's own references lead, inside the same file only: links to anywhere else are left out. */
export function partLinks(file: PackedFile, part: string): Map<string, { target: string; type: string }> {
  const cut = part.lastIndexOf('/')
  const folder = part.slice(0, cut + 1)
  const links = new Map<string, { target: string; type: string }>()
  for (const [, tag] of file.text(`${folder}_rels/${part.slice(cut + 1)}.rels`, 8 * 1024 * 1024).matchAll(/<(?:\w+:)?Relationship\b([^>]*)>/g)) {
    const word = (name: string): string => new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`).exec(tag!)?.[1] ?? ''
    if (word('TargetMode') !== 'External') {
      links.set(word('Id'), { target: placeIn(folder, word('Target')), type: word('Type').split('/').pop() ?? '' })
    }
  }
  return links
}

function placeIn(folder: string, target: string): string {
  const steps = target.startsWith('/') ? [] : folder.split('/').filter(Boolean)
  for (const step of target.split('/')) {
    if (step === '..') {
      steps.pop()
    } else if (step && step !== '.') {
      steps.push(step)
    }
  }
  return steps.join('/')
}
