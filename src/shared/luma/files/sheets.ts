// A workbook as it is shown: each cell already in words, as its format says. The same for new files, old ones and text.
export type SheetLook = {
  bold?: true
  italic?: true
  strike?: true
  color?: string
  fill?: string
  /** `false`: words that would stand on the left anyway. */
  side?: 'left' | 'center' | 'right'
  wrap?: true
}
export type SheetRow = {
  /** By column; what is missing is empty. */
  cells: (string | undefined)[]
  /** Into the workbook's looks, by column. */
  looks: (number | undefined)[]
  /** In pixels, when the file says so. */
  height?: number
}
/** Rows and columns from 0, both ends included. */
export type SheetMerge = { top: number; left: number; bottom: number; right: number }
export type Sheet = {
  /** By row; what is missing is empty. */
  rows: (SheetRow | undefined)[]
  columns: number
  /** How many rows there are in all; more than `rows` when the rest was left out. */
  total: number
  widths: Record<number, number>
  merges: SheetMerge[]
  looks: SheetLook[]
  /** So many rows at the top stay in sight. */
  frozen?: number
  /** Some cells hold a formula whose result was never saved. */
  uncounted?: true
}
export type Workbook = {
  names: string[]
  /** The one the file opens on. */
  first: number
  read: (at: number, most?: SheetLimits) => Sheet
}
export type SheetLimits = { rows: number; cells: number; columns: number }
export const SHEET_LIMITS: SheetLimits = { rows: 50_000, cells: 1_000_000, columns: 1_000 }
const CELL_CHARS = 2_000

export const cellWords = (text: string): string => (text.length > CELL_CHARS ? `${text.slice(0, CELL_CHARS)}…` : text)

/** `BC7` → 54: which column a cell is in, from 0. */
export function columnOf(cell: string): number {
  let sum = 0
  for (let at = 0; at < cell.length; at += 1) {
    const code = cell.charCodeAt(at)
    if (code < 65 || code > 90) {
      break
    }
    sum = sum * 26 + code - 64
  }
  return sum - 1
}
export function columnName(at: number): string {
  let name = ''
  for (let left = at + 1; left > 0; left = Math.floor((left - 1) / 26)) {
    name = String.fromCharCode(65 + ((left - 1) % 26)) + name
  }
  return name
}

/** Rows end where the words end, or the joined cells that hold them; rows that only have a look are not counted. */
export function endRows(sheet: Sheet, most: SheetLimits): void {
  let last = sheet.total
  for (const { top, bottom } of sheet.merges) {
    // One joined to the very bottom of the sheet does not make it that long.
    if (sheet.rows[top]?.cells.some(Boolean) && bottom < sheet.total + 100) {
      last = Math.max(last, bottom + 1)
    }
  }
  sheet.total = last
  sheet.rows.length = Math.min(last, most.rows)
}

/** What Excel's own colors stand for when a file only gives their number. */
const PALETTE = ['000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF', '800000', '008000', '000080', '808000', '800080', '008080', 'C0C0C0', '808080', '9999FF', '993366', 'FFFFCC', 'CCFFFF', '660066', 'FF8080', '0066CC', 'CCCCFF', '000080', 'FF00FF', 'FFFF00', '00FFFF', '800080', '800000', '008080', '0000FF', '00CCFF', 'CCFFFF', 'CCFFCC', 'FFFF99', '99CCFF', 'FF99CC', 'CC99FF', 'FFCC99', '3366FF', '33CCCC', '99CC00', 'FFCC00', 'FF9900', 'FF6600', '666699', '969696', '003366', '339966', '003300', '333300', '993300', '993366', '333399', '333333']
export const paletteColor = (at: number): string | undefined => {
  const color = PALETTE[at < 8 ? at : at - 8]
  return color ? `#${color}` : undefined
}
/** Black words are simply words: they follow the window's own light or dark. */
export const wordColor = (color: string | undefined): string | undefined => (color && !/^#0{6}$/.test(color) ? color : undefined)

/** Rows of a text file as a sheet; `numbers`: which cells read as numbers stand on the right. */
export function sheetOfText(rows: readonly (readonly string[])[], total: number): Sheet {
  const NUMBER = /^[-+¥$€]?\s?[\d,]+(?:\.\d+)?%?$/
  let columns = 0
  const shown = rows.map((row, at): SheetRow => {
    columns = Math.max(columns, row.length)
    return { cells: row.map(cellWords), looks: row.map((cell) => (at === 0 ? 1 : NUMBER.test(cell.trim()) ? 2 : 0)) }
  })
  return { rows: shown, columns, total, widths: {}, merges: [], looks: [{}, { bold: true }, { side: 'right' }], frozen: 1 }
}
