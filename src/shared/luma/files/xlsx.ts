// Workbooks as Excel has written them since 2007. Formulas are never worked out: what the file last saved is shown.
import { formatNumber, formatWords, builtInFormat } from './cell-format'
import { LumaFileTrouble } from './file-trouble'
import { PackedFile, partLinks } from './packed'
import { cellWords, columnOf, endRows, paletteColor, SHEET_LIMITS, wordColor, type Sheet, type SheetLimits, type SheetLook, type SheetMerge, type SheetRow, type Workbook } from './sheets'
import { attribute, attributesOf, kid, kids, plainXml, readXml, type XmlNode } from './xml'

const PART = 60 * 1024 * 1024
/** Rows of a very large sheet are read as they are unpacked, so the sheet itself may be larger. */
const SHEET = 500 * 1024 * 1024
const WORDS = 200 * 1024 * 1024

type Styles = { formats: string[]; looks: SheetLook[] }

export function themeColors(theme: XmlNode | undefined): string[] {
  const scheme = kid(theme, 'themeElements', 'clrScheme')
  const color = (name: string): string => {
    const inside = kid(scheme, name)?.kids[0]
    const value = inside?.name === 'sysClr' ? attribute(inside, 'lastClr') : attribute(inside, 'val')
    return `#${/^[0-9a-f]{6}$/i.test(value ?? '') ? value : '000000'}`
  }
  // Excel counts light before dark.
  return scheme ? ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'].map(color) : []
}

/** Lighter or darker by a share of what is left. */
export function tinted(color: string, tint: number): string {
  const parts = [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16))
  return `#${parts
    .map((part) => Math.round(tint < 0 ? part * (1 + tint) : part + (255 - part) * tint))
    .map((part) => Math.max(0, Math.min(255, part)).toString(16).padStart(2, '0'))
    .join('')}`
}

function colorOf(node: XmlNode | undefined, theme: readonly string[]): string | undefined {
  if (!node) {
    return undefined
  }
  const rgb = attribute(node, 'rgb')
  const from = attribute(node, 'theme')
  const indexed = attribute(node, 'indexed')
  const color = rgb && /^[0-9a-f]{6,8}$/i.test(rgb) ? `#${rgb.slice(-6)}` : from ? theme[Number(from)] : indexed ? paletteColor(Number(indexed)) : undefined
  const tint = Number(attribute(node, 'tint') ?? 0)
  return color && tint ? tinted(color, tint) : color
}

const on = (node: XmlNode | undefined): boolean => node !== undefined && !/^(?:0|false)$/.test(attribute(node, 'val') ?? '1')

function stylesOf(file: PackedFile, theme: readonly string[], part: string): Styles {
  const root = readXml(file.text(part, PART))
  const own = new Map(kids(kid(root, 'numFmts'), 'numFmt').map((node) => [Number(attribute(node, 'numFmtId')), attribute(node, 'formatCode') ?? '']))
  const fonts = kids(kid(root, 'fonts'), 'font').map((font): SheetLook => {
    const color = wordColor(colorOf(kid(font, 'color'), theme))
    return { ...(on(kid(font, 'b')) ? { bold: true } : {}), ...(on(kid(font, 'i')) ? { italic: true } : {}), ...(on(kid(font, 'strike')) ? { strike: true } : {}), ...(color ? { color } : {}) }
  })
  const fills = kids(kid(root, 'fills'), 'fill').map((fill): SheetLook => {
    const pattern = kid(fill, 'patternFill')
    const color = attribute(pattern, 'patternType') === 'solid' ? colorOf(kid(pattern, 'fgColor'), theme) : undefined
    return color && !/^#f{6}$/i.test(color) ? { fill: color } : {}
  })
  const formats: string[] = []
  const looks: SheetLook[] = []
  for (const xf of kids(kid(root, 'cellXfs'), 'xf')) {
    const id = Number(attribute(xf, 'numFmtId') ?? 0)
    formats.push(own.get(id) ?? builtInFormat(id))
    const alignment = kid(xf, 'alignment')
    const side = attribute(alignment, 'horizontal')
    looks.push({
      ...fonts[Number(attribute(xf, 'fontId') ?? 0)],
      ...fills[Number(attribute(xf, 'fillId') ?? 0)],
      ...(side === 'center' || side === 'centerContinuous' ? { side: 'center' } : side === 'right' ? { side: 'right' } : side === 'left' ? { side: 'left' } : {}),
      ...(attribute(alignment, 'wrapText') === '1' || attribute(alignment, 'wrapText') === 'true' ? { wrap: true } : {})
    })
  }
  return { formats, looks }
}

/** What each cell of words points to. Words said aloud beside Japanese or Chinese ones are not part of them. */
function sharedWords(file: PackedFile, part: string): string[] {
  const words: string[] = []
  let left = ''
  const decoder = new TextDecoder()
  file.pieces(part, (piece) => {
    left += decoder.decode(piece, { stream: true })
    let from = 0
    for (;;) {
      const start = /<(?:\w+:)?si(?:\s[^>]*)?(\/)?>/g
      start.lastIndex = from
      const open = start.exec(left)
      if (!open) {
        break
      }
      if (open[1]) {
        words.push('')
        from = start.lastIndex
        continue
      }
      const end = left.indexOf(open[0].includes(':') ? `</${open[0].slice(1, open[0].indexOf(':'))}:si>` : '</si>', start.lastIndex)
      if (end < 0) {
        break
      }
      words.push(textIn(left.slice(start.lastIndex, end)))
      from = left.indexOf('>', end) + 1
    }
    left = left.slice(from)
  }, WORDS)
  return words
}

const textIn = (xml: string): string => {
  let said = ''
  for (const [, inside] of xml.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, '').matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([^<]*)</g)) {
    said += inside
  }
  // Characters XML can't hold are written as _x000D_.
  return cellWords(plainXml(said).replace(/_x([0-9A-F]{4})_/g, (_all, hex: string) => (hex === '000D' ? '' : String.fromCharCode(parseInt(hex, 16)))))
}

/** A day written as words, `2026-12-25T08:00:00`, as its number. */
const isoDay = (text: string): number => (Date.parse(/[zZ]|[+-]\d\d:\d\d$/.test(text) ? text : `${text.includes('T') ? text : `${text}T00:00:00`}Z`) - Date.UTC(1899, 11, 30)) / 86_400_000

const POINT = 4 / 3

export function openXlsx(bytes: Uint8Array): Workbook {
  const file = new PackedFile(bytes)
  const main = [...partLinks(file, '').values()].find(({ type }) => type === 'officeDocument')?.target ?? 'xl/workbook.xml'
  const book = readXml(file.text(main, PART))
  if (book.name !== 'workbook') {
    throw new LumaFileTrouble('broken')
  }
  const links = partLinks(file, main)
  const from1904 = /^(?:1|true)$/.test(attribute(kid(book, 'workbookPr'), 'date1904') ?? '')
  const listed = kids(kid(book, 'sheets'), 'sheet')
    .map((node) => ({ name: attribute(node, 'name') ?? '', hidden: (attribute(node, 'state') ?? 'visible') !== 'visible', link: links.get(node.attributes['r:id'] ?? attribute(node, 'id') ?? '') }))
    .filter(({ link }) => link?.type === 'worksheet' || (link !== undefined && file.has(link.target) && link.type !== 'chartsheet'))
  const shown = listed.filter(({ hidden }) => !hidden)
  const sheets = shown.length > 0 ? shown : listed
  if (sheets.length === 0) {
    throw new LumaFileTrouble('broken')
  }
  const active = kids(kid(book, 'sheets'), 'sheet')[Number(attribute(kid(book, 'bookViews', 'workbookView'), 'activeTab') ?? 0)]
  const partOf = (type: string): string | undefined => [...links.values()].find((link) => link.type === type)?.target
  let common: { styles: Styles; words: string[] } | null = null
  return {
    names: sheets.map(({ name }) => name),
    first: Math.max(0, sheets.findIndex(({ name }) => name === attribute(active, 'name'))),
    read: (at, most = SHEET_LIMITS) => {
      common ??= {
        styles: stylesOf(file, themeColors(readXml(file.text(partOf('theme') ?? 'xl/theme/theme1.xml', PART))), partOf('styles') ?? 'xl/styles.xml'),
        words: sharedWords(file, partOf('sharedStrings') ?? 'xl/sharedStrings.xml')
      }
      return readSheet(file, sheets[at]?.link?.target ?? '', { ...common, from1904 }, most)
    }
  }
}

function readSheet(
  file: PackedFile,
  part: string,
  { styles, words, from1904 }: { styles: Styles; words: readonly string[]; from1904: boolean },
  most: SheetLimits
): Sheet {
  // Colors a number's own format gives it are looks of their own.
  const looks = [...styles.looks]
  const colored = new Map<string, number>()
  const lookOf = (style: number, color?: string, side?: 'right' | 'center'): number | undefined => {
    const base = looks[style]
    if (!color && (!side || base?.side)) {
      return base && Object.keys(base).length > 0 ? style : undefined
    }
    const key = `${style} ${color ?? ''} ${side ?? ''}`
    if (!colored.has(key)) {
      colored.set(key, looks.length)
      looks.push({ ...(side ? { side } : {}), ...base, ...(color ? { color } : {}) })
    }
    return colored.get(key)
  }
  const sheet: Sheet = { rows: [], columns: 0, total: 0, widths: {}, merges: [], looks }
  let cells = 0
  let full = false
  let next = 0
  const takeRow = (tag: string, inside: string): void => {
    const head = attributesOf(tag)
    const row = head.r ? Number(head.r) - 1 : next
    next = row + 1
    if (!(row >= 0 && row < 1_048_576)) {
      return
    }
    if (full || row >= most.rows || cells >= most.cells) {
      full = true
      // A formatted row with nothing in it does not make the table longer.
      sheet.total = /<(?:\w+:)?(?:v|t)\b/.test(inside) ? Math.max(sheet.total, row + 1) : sheet.total
      return
    }
    const height = head.ht ? Math.round(Number(head.ht) * POINT) : undefined
    const found: SheetRow = { cells: [], looks: [], ...(height ? { height } : {}) }
    if (/^(?:1|true)$/.test(head.hidden ?? '')) {
      found.height = 0
    }
    let said = false
    let across = 0
    for (const [, attributes, body] of inside.matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
      const place = /\br="([A-Z]+)/.exec(attributes!)?.[1]
      const column = place ? columnOf(place) : across
      across = column + 1
      if (column >= most.columns) {
        continue
      }
      const style = Number(/\bs="(\d+)"/.exec(attributes!)?.[1] ?? 0)
      const type = /\bt="(\w+)"/.exec(attributes!)?.[1] ?? 'n'
      const value = body === undefined ? undefined : /<(?:\w+:)?v(?:\s[^>]*)?>([^<]+)</.exec(body)?.[1]
      const code = styles.formats[style] ?? 'General'
      let text = ''
      let color: string | undefined
      let side: 'right' | 'center' | undefined
      if (type === 'inlineStr') {
        text = formatWords(textIn(body ?? ''), code)
      } else if (value === undefined) {
        const formula = /<(?:\w+:)?f(?:\s[^>]*)?>([^<]+)</.exec(body ?? '')?.[1]
        if (formula) {
          text = cellWords(`=${plainXml(formula)}`)
          sheet.uncounted = true
        }
      } else if (type === 's') {
        text = formatWords(words[Number(value)] ?? '', code)
      } else if (type === 'str') {
        text = formatWords(cellWords(plainXml(value)), code)
      } else if (type === 'b') {
        text = value === '1' || value === 'true' ? 'TRUE' : 'FALSE'
        side = 'center'
      } else if (type === 'e') {
        text = plainXml(value)
        side = 'center'
      } else {
        const number = type === 'd' ? isoDay(value) - (from1904 ? 1_462 : 0) : Number(value)
        if (value.trim() !== '') {
          const written = formatNumber(number, type === 'd' && code === 'General' ? 'yyyy/m/d' : code, from1904)
          text = written.text
          color = written.color
          side = 'right'
        }
      }
      const look = lookOf(style, color, side)
      if (text) {
        found.cells[column] = text
        cells += 1
        said = true
        sheet.columns = Math.max(sheet.columns, column + 1)
      }
      if (look !== undefined) {
        found.looks[column] = look
        if (looks[look]!.fill && column < sheet.columns + 50) {
          sheet.columns = Math.max(sheet.columns, column + 1)
        }
      }
    }
    if (said) {
      sheet.total = Math.max(sheet.total, row + 1)
    }
    if (said || found.looks.length > 0 || found.height !== undefined) {
      sheet.rows[row] = found
    }
  }

  // Rows are taken as they come out; what stands before and after them is small.
  let left = ''
  let before = ''
  let state: 'before' | 'rows' | 'after' = 'before'
  const decoder = new TextDecoder()
  const START = /<(\w+:)?sheetData\b[^>]*?(\/)?>/
  const there = file.pieces(part, (piece) => {
    left += decoder.decode(piece, { stream: true })
    if (state === 'before') {
      const start = START.exec(left)
      if (!start) {
        return true
      }
      before = left.slice(0, start.index)
      left = left.slice(start.index + start[0].length)
      state = start[2] ? 'after' : 'rows'
    }
    if (state === 'rows') {
      let from = 0
      const OPEN = /<(?:\w+:)?row\b([^>]*?)(\/)?>|<\/(?:\w+:)?sheetData>/g
      for (;;) {
        OPEN.lastIndex = from
        const open = OPEN.exec(left)
        if (!open) {
          break
        }
        if (open[0].startsWith('</')) {
          state = 'after'
          from = OPEN.lastIndex
          break
        }
        if (open[2]) {
          takeRow(open[1]!, '')
          from = OPEN.lastIndex
          continue
        }
        const end = /<\/(?:\w+:)?row>/g
        end.lastIndex = OPEN.lastIndex
        const close = end.exec(left)
        if (!close) {
          from = open.index
          break
        }
        takeRow(open[1]!, left.slice(OPEN.lastIndex, close.index))
        from = end.lastIndex
      }
      left = left.slice(from)
    }
    // A glance at the first rows needs nothing of what follows them.
    return !(full && most.rows < 100)
  }, SHEET)
  if (!there || (state === 'before' && !/<(?:\w+:)?worksheet\b/.test(left))) {
    throw new LumaFileTrouble('broken')
  }
  for (const [, tag] of before.matchAll(/<(?:\w+:)?col\b([^>]*)>/g)) {
    const column = attributesOf(tag!)
    const width = /^(?:1|true)$/.test(column.hidden ?? '') ? 0 : Math.round(Number(column.width) * 7 + 5)
    for (let at = Number(column.min) - 1; at < Math.min(Number(column.max), most.columns, 2_000) && Number.isFinite(width); at += 1) {
      sheet.widths[at] = Math.min(width, 900)
    }
  }
  for (const [, ref] of left.matchAll(/<(?:\w+:)?mergeCell\b[^>]*?\bref="([^"]+)"/g)) {
    const merge = mergeOf(ref!)
    if (merge && merge.top < sheet.rows.length && merge.left < most.columns && sheet.merges.length < 20_000) {
      sheet.merges.push(merge)
      sheet.columns = Math.max(sheet.columns, Math.min(merge.right + 1, most.columns, sheet.columns + 50))
    }
  }
  const pane = /<(?:\w+:)?pane\b([^>]*)>/.exec(before)?.[1]
  const frozen = pane && /\bstate="frozen/.test(pane) ? Number(attributesOf(pane).ySplit ?? 0) : 0
  if (frozen > 0 && frozen < 20) {
    sheet.frozen = frozen
  }
  // Rows that only have a look end where the words end.
  endRows(sheet, most)
  return sheet
}

function mergeOf(ref: string): SheetMerge | null {
  const found = /^\$?([A-Z]+)\$?(\d+):\$?([A-Z]+)\$?(\d+)$/.exec(ref)
  return found ? { left: columnOf(found[1]!), top: Number(found[2]) - 1, right: columnOf(found[3]!), bottom: Number(found[4]) - 1 } : null
}

