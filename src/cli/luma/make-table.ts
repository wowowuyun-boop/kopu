// Tables made without any library: a workbook as Excel writes one, or a CSV. What a Bot asks for with `orca luma table`.
// The command line is shipped without packages, so nothing here may need one.
import { crc32, deflateRawSync } from 'node:zlib'
import { columnName, columnOf } from '../../shared/luma/files/sheets'

export type TableSheet = { name: string; rows: string[][]; literal?: (string | number | boolean)[][] }

/** Cells between 「|」, a line a row; a Markdown table's outer marks and its line of dashes are no part of it. */
export function rowsOfText(text: string): string[][] {
  const marked = text.trimStart().startsWith('|')
  const rows = text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .filter((line) => line.trim() !== '' && !/^[\s|:-]*-{3}[\s|:-]*$/.test(line))
    .map((line) => {
      const cells = line.split(/(?<!\\)\|/).map((cell) => cell.replaceAll('\\|', '|').trim())
      return marked ? cells.slice(cells[0] === '' ? 1 : 0, cells.length > 2 && cells.at(-1) === '' ? -1 : undefined) : cells
    })
  const wide = Math.max(1, ...rows.map((row) => row.length))
  return rows.map((row) => [...row, ...Array.from({ length: wide - row.length }, () => '')])
}

type Cell =
  | { is: 'words'; text: string }
  | { is: 'number'; value: number; look: Look }
  | { is: 'sum'; formula: string; value: number; look: Look }
type Look = 'plain' | 'money' | 'share' | 'day'
/** Places in `cellXfs` below. */
const LOOKS: Record<Look, number> = { plain: 2, money: 3, share: 4, day: 5 }
const DAY_ZERO = Date.UTC(1899, 11, 30)

function readCell(text: string): Cell {
  const day = /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/.exec(text)
  if (day) {
    const [year, month, date] = [Number(day[1]), Number(day[2]), Number(day[3])]
    const at = Date.UTC(year, month - 1, date)
    const real = new Date(at)
    if (year >= 1900 && real.getUTCMonth() === month - 1 && real.getUTCDate() === date) {
      return { is: 'number', value: (at - DAY_ZERO) / 86_400_000, look: 'day' }
    }
  }
  const number = /^([¥￥]?)(-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)(%?)$/.exec(text)
  const digits = number?.[2]!.replaceAll(',', '') ?? ''
  // A phone number, a card number or 007 is words, not a sum of money.
  if (number && !/^-?0\d/.test(digits) && digits.replace(/\D/g, '').length <= 10) {
    const value = Number(digits)
    return number[3]
      ? { is: 'number', value: value / 100, look: 'share' }
      : { is: 'number', value, look: number[1] ? 'money' : 'plain' }
  }
  return { is: 'words', text }
}

const FUNCTIONS: Record<string, (list: number[]) => number> = {
  SUM: (list) => list.reduce((sum, value) => sum + value, 0),
  AVERAGE: (list) => (list.length > 0 ? list.reduce((sum, value) => sum + value, 0) / list.length : Number.NaN),
  COUNT: (list) => list.length,
  MAX: (list) => (list.length > 0 ? Math.max(...list) : 0),
  MIN: (list) => (list.length > 0 ? Math.min(...list) : 0)
}

/** Works out plain sums over the sheet's own cells; null for anything else, which is then only words. */
function workOut(formula: string, at: (row: number, column: number) => number | null | undefined): number | null {
  const tokens = formula.toUpperCase().match(/[A-Z]{1,3}\d{1,5}(?::[A-Z]{1,3}\d{1,5})?|[A-Z]+|\d+(?:\.\d+)?|[-+*/(),]|\S/g) ?? []
  let next = 0
  const fail = (): never => {
    throw new RangeError(formula)
  }
  const spot = (cell: string): [number, number] => [Number(/\d+$/.exec(cell)![0]) - 1, columnOf(cell)]
  const one = (cell: string): number => {
    const value = at(...spot(cell))
    // Words in a sum are Excel's #VALUE!, and a cell that is not there is nothing.
    return value === null ? fail() : (value ?? 0)
  }
  const list = (): number[] => {
    const values: number[] = []
    do {
      const token = tokens[next] ?? fail()
      if (token.includes(':')) {
        next += 1
        const [from, to] = token.split(':').map(spot) as [[number, number], [number, number]]
        for (let row = from[0]; row <= Math.min(to[0], from[0] + 20_000); row += 1) {
          for (let column = from[1]; column <= to[1]; column += 1) {
            const value = at(row, column)
            if (typeof value === 'number') {
              values.push(value)
            }
          }
        }
      } else {
        values.push(sum())
      }
    } while (tokens[next] === ',' && (next += 1))
    return values
  }
  const atom = (): number => {
    const token = tokens[next] ?? fail()
    next += 1
    if (token === '-') {
      return -atom()
    }
    if (token === '(') {
      const value = sum()
      return tokens[next++] === ')' ? value : fail()
    }
    if (/^\d/.test(token)) {
      return Number(token)
    }
    if (/^[A-Z]{1,3}\d+$/.test(token)) {
      return one(token)
    }
    const known = Object.hasOwn(FUNCTIONS, token) ? FUNCTIONS[token] : undefined
    if (known && tokens[next++] === '(') {
      const values = list()
      return tokens[next++] === ')' ? known(values) : fail()
    }
    return fail()
  }
  const times = (): number => {
    let value = atom()
    while (tokens[next] === '*' || tokens[next] === '/') {
      value = tokens[next++] === '*' ? value * atom() : value / atom()
    }
    return value
  }
  function sum(): number {
    let value = times()
    while (tokens[next] === '+' || tokens[next] === '-') {
      value = tokens[next++] === '+' ? value + times() : value - times()
    }
    return value
  }
  try {
    const value = sum()
    return next === tokens.length && Number.isFinite(value) ? Math.round(value * 1e10) / 1e10 : null
  } catch (error) {
    if (error instanceof RangeError) {
      return null
    }
    throw error
  }
}

/** Every cell read, sums worked out from the others. A formula that is no plain sum stays words: none reaches outside. */
export function readCells(rows: readonly (readonly string[])[]): Cell[][] {
  const made: (Cell | 'busy' | undefined)[][] = rows.map((row) => row.map(() => undefined))
  const cellAt = (row: number, column: number): Cell | undefined => {
    const text = rows[row]?.[column]
    if (text === undefined) {
      return undefined
    }
    const known = made[row]![column]
    if (known === 'busy') {
      throw new RangeError('round and round')
    }
    if (known) {
      return known
    }
    made[row]![column] = 'busy'
    let cell: Cell = row === 0 ? { is: 'words', text } : readCell(text)
    if (row > 0 && /^=./.test(text)) {
      let look: Look = 'plain'
      const value = workOut(text.slice(1), (r, c) => {
        const other = cellAt(r, c)
        if (other && other.is !== 'words' && other.look === 'money') {
          look = 'money'
        }
        return other === undefined || (other.is === 'words' && other.text === '') ? undefined : other.is === 'words' ? null : other.value
      })
      cell = value === null ? { is: 'words', text } : { is: 'sum', formula: text.slice(1).toUpperCase(), value, look }
    }
    made[row]![column] = cell
    return cell
  }
  return rows.map((row, r) => row.map((_text, c) => cellAt(r, c)!))
}

const xml = (text: string): string =>
  text
    // Characters XML can't hold.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const RELS = 'http://schemas.openxmlformats.org/package/2006/relationships'
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

/** 汉字 are two wide. */
const widthOf = (text: string): number => [...text].reduce((sum, mark) => sum + (/[\u1100-\u{3fffd}]/u.test(mark) ? 2 : 1), 0)

function sheetXml(cells: readonly (readonly Cell[])[], rows: readonly (readonly string[])[], blank: number): string {
  const wide = rows[0]?.length ?? 1
  const columns = Array.from({ length: wide }, (_, column) => {
    const most = Math.max(...rows.map((row) => widthOf((row[column] ?? '').startsWith('=') ? '0,000.00' : (row[column] ?? ''))))
    return `<col min="${column + 1}" max="${column + 1}" width="${Math.min(50, Math.max(10, most + 4))}" customWidth="1"/>`
  })
  const cellXml = (cell: Cell, row: number, column: number): string => {
    const at = `r="${columnName(column)}${row + 1}"`
    if (cell.is === 'words') {
      const style = row === 0 ? 1 : 2
      return cell.text === '' ? `<c ${at} s="${style}"/>` : `<c ${at} s="${style}" t="inlineStr"><is><t xml:space="preserve">${xml(cell.text)}</t></is></c>`
    }
    return `<c ${at} s="${LOOKS[cell.look]}">${cell.is === 'sum' ? `<f>${xml(cell.formula)}</f>` : ''}<v>${cell.value}</v></c>`
  }
  const all = [...cells, ...Array.from({ length: blank }, () => Array.from({ length: wide }, (): Cell => ({ is: 'words', text: '' })))]
  return `${HEAD}<worksheet xmlns="${MAIN}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="18" customHeight="1"/><cols>${columns.join('')}</cols><sheetData>${all
    .map((row, r) => `<row r="${r + 1}">${row.map((cell, c) => cellXml(cell, r, c)).join('')}</row>`)
    .join('')}</sheetData></worksheet>`
}

const STYLES = `${HEAD}<styleSheet xmlns="${MAIN}"><numFmts count="2"><numFmt numFmtId="164" formatCode="&quot;¥&quot;#,##0.00"/><numFmt numFmtId="165" formatCode="yyyy\\-mm\\-dd"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Microsoft YaHei"/></font><font><b/><sz val="11"/><name val="Microsoft YaHei"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEFEFED"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border>${['left', 'right', 'top', 'bottom'].map((side) => `<${side} style="thin"><color rgb="FFD9D9D6"/></${side}>`).join('')}<diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="6"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>${[0, 164, 10, 165].map((format) => `<xf numFmtId="${format}" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>`).join('')}</cellXfs></styleSheet>`

/** A sheet's name as Excel takes it: short, none of its marks, and no two alike. */
function sheetNames(sheets: readonly TableSheet[]): string[] {
  const taken = new Set<string>()
  return sheets.map(({ name }, at) => {
    const clean = name.replace(/[\\/?*[\]:]/g, ' ').replace(/^'+|'+$/g, '').trim().slice(0, 28) || `表${at + 1}`
    let free = clean
    for (let n = 2; taken.has(free.toLowerCase()); n += 1) {
      free = `${clean.slice(0, 25)} ${n}`
    }
    taken.add(free.toLowerCase())
    return free
  })
}

/** The files packed as Office reads them, dated 1980 so the same table is the same file. */
function pack(files: Readonly<Record<string, string>>): Buffer {
  const parts: Buffer[] = []
  const list: Buffer[] = []
  let at = 0
  for (const [name, text] of Object.entries(files)) {
    const [title, plain] = [Buffer.from(name, 'utf8'), Buffer.from(text, 'utf8')]
    const packed = deflateRawSync(plain)
    // Version 2.0, names in UTF-8, deflated, 1980-01-01, then the sum and the sizes: alike in both places.
    const facts = Buffer.alloc(26)
    facts.writeUInt16LE(20, 0)
    facts.writeUInt16LE(0x0800, 2)
    facts.writeUInt16LE(8, 4)
    facts.writeUInt16LE(0x21, 8)
    facts.writeUInt32LE(crc32(plain), 10)
    facts.writeUInt32LE(packed.length, 14)
    facts.writeUInt32LE(plain.length, 18)
    facts.writeUInt16LE(title.length, 22)
    parts.push(Buffer.from('PK\u0003\u0004', 'latin1'), facts, title, packed)
    const tail = Buffer.alloc(14)
    tail.writeUInt32LE(at, 10)
    list.push(Buffer.from('PK\u0001\u0002\u0014\u0000', 'latin1'), facts, tail, title)
    at += 30 + title.length + packed.length
  }
  const listed = Buffer.concat(list)
  const end = Buffer.alloc(18)
  const count = Object.keys(files).length
  end.writeUInt16LE(count, 4)
  end.writeUInt16LE(count, 6)
  end.writeUInt32LE(listed.length, 8)
  end.writeUInt32LE(at, 12)
  return Buffer.concat([...parts, listed, Buffer.from('PK\u0005\u0006', 'latin1'), end])
}

/** `blank`: empty rows with their lines drawn, to be filled in. */
export function makeXlsx(sheets: readonly TableSheet[], blank = 0): Buffer {
  const names = sheetNames(sheets)
  const files: Record<string, string> = {
    '[Content_Types].xml': `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, at) => `<Override PartName="/xl/worksheets/sheet${at + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`,
    '_rels/.rels': `${HEAD}<Relationships xmlns="${RELS}"><Relationship Id="rId1" Type="${OFFICE}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${OFFICE}"><sheets>${names.map((name, at) => `<sheet name="${xml(name)}" sheetId="${at + 1}" r:id="rId${at + 1}"/>`).join('')}</sheets><calcPr calcId="0" fullCalcOnLoad="1"/></workbook>`,
    'xl/_rels/workbook.xml.rels': `${HEAD}<Relationships xmlns="${RELS}">${sheets.map((_, at) => `<Relationship Id="rId${at + 1}" Type="${OFFICE}/worksheet" Target="worksheets/sheet${at + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${OFFICE}/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': STYLES,
    ...Object.fromEntries(sheets.map(({ rows,literal }, at) => [`xl/worksheets/sheet${at + 1}.xml`, sheetXml(literal?.map(row=>row.map((value):Cell=>typeof value==='number'?{is:'number',value,look:'plain'}:{is:'words',text:String(value)}))??readCells(rows), rows, blank)]))
  }
  return pack(files)
}

export function makeCsv({ rows }: TableSheet, blank = 0): Buffer {
  const wide = rows[0]?.length ?? 1
  const quoted = (text: string): string => (/[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text)
  const cells = readCells(rows).map((row, r) =>
    row.map((cell, c) => {
      const text = cell.is === 'sum' ? String(cell.value) : rows[r]![c]!
      // Left to itself Excel would run it.
      return /^[=+@]|^-(?!\d)/.test(text) ? `'${text}` : text
    })
  )
  const all = [...cells, ...Array.from({ length: blank }, () => Array.from({ length: wide }, () => ''))]
  // Excel reads it as Chinese only with this mark in front.
  return Buffer.from(`\ufeff${all.map((row) => row.map(quoted).join(',')).join('\r\n')}\r\n`, 'utf8')
}
