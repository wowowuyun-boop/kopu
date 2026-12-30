// How wide and how high each cell stands. Everything is known before anything is drawn, so only what is in sight is.
import type { Sheet, SheetMerge } from '../../../../../shared/luma/files/sheets'

const LINE = 20
export const ROW = 28
const PAD = 16
const WIDEST = 420
const LOOKED_AT = 300

/** About how wide words are at the table's size: a Chinese sign takes the room of two Latin ones. */
export function roughWidth(text: string): number {
  let width = 0
  for (let at = 0; at < text.length; at += 1) {
    const code = text.charCodeAt(at)
    width += code > 0x2e80 ? 14 : code >= 65 && code <= 90 ? 9.4 : 7.8
  }
  return width
}

export type SheetMeasures = {
  /** Where each column and row begins; one more at the end for where the last one stops. */
  across: number[]
  down: number[]
  /** The merge a cell begins, and those it is hidden by, by `row:column`. */
  merges: Map<string, SheetMerge>
  covered: Set<string>
}

export function measureSheet({ rows, columns, widths, merges, looks }: Sheet): SheetMeasures {
  const begins = new Map<string, SheetMerge>()
  const covered = new Set<string>()
  for (const merge of merges) {
    begins.set(`${merge.top}:${merge.left}`, merge)
    const cells = (merge.bottom - merge.top + 1) * (merge.right - merge.left + 1)
    // A merge over a whole column only hides what could be in it.
    for (let row = merge.top; row <= Math.min(merge.bottom, rows.length) && cells < 1e7; row += 1) {
      for (let column = merge.left; column <= Math.min(merge.right, columns); column += 1) {
        if (row !== merge.top || column !== merge.left) {
          covered.add(`${row}:${column}`)
        }
      }
    }
  }
  const wanted = Array.from({ length: columns }, () => 0)
  rows.slice(0, LOOKED_AT).forEach((row, at) =>
    row?.cells.forEach((text, column) => {
      if (text && column < columns && !begins.has(`${at}:${column}`)) {
        const look = looks[row.looks[column] ?? -1]
        const own = Math.max(...text.split('\n').map(roughWidth)) * (look?.bold ? 1.06 : 1) + PAD
        // The file's own width holds for words, which may run on or wrap; numbers must fit whole.
        if (widths[column] === undefined ? !look?.wrap || own < 240 : look?.side === 'right') {
          wanted[column] = Math.max(wanted[column]!, Math.min(own, WIDEST))
        }
      }
    })
  )
  const across = [0]
  for (let column = 0; column < columns; column += 1) {
    const own = widths[column]
    across.push(across[column]! + (own === 0 ? 0 : Math.round(Math.max(own ?? 72, wanted[column]!, 36))))
  }
  const down = [0]
  for (let at = 0; at < rows.length; at += 1) {
    const row = rows[at]
    let height = row?.height === 0 ? 0 : Math.max(ROW, row?.height ?? 0)
    if (height > 0 && row) {
      row.cells.forEach((text, column) => {
        const look = looks[row.looks[column] ?? -1]
        if (text && (look?.wrap || text.includes('\n')) && !begins.has(`${at}:${column}`)) {
          const room = Math.max(20, (across[column + 1] ?? 0) - (across[column] ?? 0) - PAD)
          const lines = look?.wrap ? text.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(roughWidth(line) / room)), 0) : 1
          height = Math.max(height, Math.min(lines, 14) * LINE + 8)
        }
      })
    }
    down.push(down[at]! + height)
  }
  return { across, down, merges: begins, covered }
}

/** The last place that begins at or before `where`. */
export function placeAt(starts: readonly number[], where: number): number {
  let low = 0
  let high = starts.length - 1
  while (low < high) {
    const middle = (low + high + 1) >> 1
    if (starts[middle]! <= where) {
      low = middle
    } else {
      high = middle - 1
    }
  }
  return low
}
