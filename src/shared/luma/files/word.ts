// A Word document as it reads: headings, paragraphs, lists, tables and pictures. Not its pages: where they break is
// Word's own business. Links stay words, and anything outside the file is left out.
import { LumaFileTrouble } from './file-trouble'
import { PackedFile, partLinks } from './packed'
import { attribute, kid, kids, readXml, type XmlNode } from './xml'

export type WordRun = {
  text: string
  bold?: true
  italic?: true
  underline?: true
  strike?: true
  /** Marked with a pen or a background. */
  marked?: true
  color?: string
  raised?: 'up' | 'down'
}
export type WordPicture = { picture: string; width?: number; height?: number }
export type WordBlock =
  | {
      is: 'text'
      /** 1 to 6 for headings; 0 is the title. */
      heading?: number
      side?: 'center' | 'right'
      list?: { depth: number; mark: string }
      runs: (WordRun | WordPicture)[]
    }
  | { is: 'table'; rows: { cells: { blocks: WordBlock[]; span: number; down: number; fill?: string }[] }[] }
export type WordText = {
  blocks: WordBlock[]
  pictures: Record<string, { type: string; bytes: Uint8Array }>
  /** Left out because there was too much. */
  cut?: true
}

const PART = 80 * 1024 * 1024
const BLOCKS_MOST = 20_000
const PICTURE_BYTES = 30 * 1024 * 1024
const PICTURES_BYTES = 150 * 1024 * 1024

const PICTURE_TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', svg: 'image/svg+xml' }

/** Pictures of an office file, each taken once; kinds a browser does not draw are left out. */
export class OfficePictures {
  readonly taken: Record<string, { type: string; bytes: Uint8Array }> = {}
  private left = PICTURES_BYTES
  constructor(private readonly file: PackedFile) {}

  take(target: string | undefined): string | null {
    const type = PICTURE_TYPES[target?.split('.').pop()?.toLowerCase() ?? '']
    if (!target || !type) {
      return null
    }
    if (!this.taken[target]) {
      const bytes = this.left > 0 ? this.file.read(target, PICTURE_BYTES) : null
      if (!bytes) {
        return null
      }
      this.left -= bytes.length
      this.taken[target] = { type, bytes }
    }
    return target
  }
}

type Style = { name: string; based?: string; heading?: number; bold?: boolean; italic?: boolean; list?: { id: string; depth: number }; side?: string }
const on = (node: XmlNode | undefined): boolean | undefined => (node ? !/^(?:0|false|none|off)$/.test(attribute(node, 'val') ?? '1') : undefined)

function headingOf(name: string, outline: string | undefined): number | undefined {
  if (/^(?:title|标题)$/i.test(name)) {
    return 0
  }
  const level = /^(?:heading|标题)\s*([1-9])$/i.exec(name)?.[1]
  const at = level ? Number(level) : outline !== undefined && Number(outline) < 9 ? Number(outline) + 1 : undefined
  return at === undefined ? undefined : Math.min(at, 6)
}

function stylesOf(xml: XmlNode): (id: string | undefined) => Style {
  const own = new Map<string, Style>()
  for (const style of kids(xml, 'style')) {
    const paragraph = kid(style, 'pPr')
    const run = kid(style, 'rPr')
    const name = attribute(kid(style, 'name'), 'val') ?? ''
    const list = kid(paragraph, 'numPr')
    own.set(attribute(style, 'styleId') ?? '', {
      name,
      based: attribute(kid(style, 'basedOn'), 'val'),
      heading: headingOf(name, attribute(kid(paragraph, 'outlineLvl'), 'val')),
      bold: on(kid(run, 'b')),
      italic: on(kid(run, 'i')),
      side: attribute(kid(paragraph, 'jc'), 'val'),
      ...(list ? { list: { id: attribute(kid(list, 'numId'), 'val') ?? '', depth: Number(attribute(kid(list, 'ilvl'), 'val') ?? 0) } } : {})
    })
  }
  const whole = new Map<string, Style>()
  const of = (id: string | undefined, turns = 0): Style => {
    const had = whole.get(id ?? '')
    if (had) {
      return had
    }
    const style = own.get(id ?? '')
    const under = style?.based && turns < 20 ? of(style.based, turns + 1) : undefined
    const all: Style = { name: style?.name ?? '' }
    for (const from of [under, style]) {
      for (const key of ['heading', 'bold', 'italic', 'list', 'side'] as const) {
        if (from?.[key] !== undefined) {
          Object.assign(all, { [key]: from[key] })
        }
      }
    }
    whole.set(id ?? '', all)
    return all
  }
  return (id) => of(id)
}

const CHINESE = '零一二三四五六七八九'
function chinese(value: number): string {
  if (value < 10) {
    return CHINESE[value]!
  }
  if (value < 100) {
    return `${value < 20 ? '' : CHINESE[Math.floor(value / 10)]}十${value % 10 ? CHINESE[value % 10] : ''}`
  }
  return String(value)
}
function roman(value: number): string {
  const steps: [number, string][] = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]
  let left = Math.min(value, 3_999)
  let text = ''
  for (const [size, sign] of steps) {
    while (left >= size) {
      text += sign
      left -= size
    }
  }
  return text
}
function counted(value: number, how: string): string {
  if (/^(?:chinese|ideograph|japanese|taiwanese)/i.test(how) && !/EnclosedCircle/i.test(how)) {
    return chinese(value)
  }
  const letter = String.fromCharCode(97 + ((value - 1) % 26)).repeat(Math.floor((value - 1) / 26) + 1)
  switch (how) {
    case 'decimalZero':
      return String(value).padStart(2, '0')
    case 'lowerLetter':
      return letter
    case 'upperLetter':
      return letter.toUpperCase()
    case 'lowerRoman':
      return roman(value)
    case 'upperRoman':
      return roman(value).toUpperCase()
    case 'decimalEnclosedCircle':
    case 'decimalEnclosedCircleChinese':
    case 'ideographEnclosedCircle':
      return value <= 20 ? String.fromCharCode(0x245f + value) : String(value)
    default:
      return String(value)
  }
}

/** The mark in front of each item, counted on as Word does. */
function listsOf(xml: XmlNode): (id: string, depth: number) => string | null {
  type Level = { start: number; how: string; words: string }
  const shapes = new Map<string, Map<number, Level>>()
  const levelsIn = (node: XmlNode): Map<number, Level> =>
    new Map(
      kids(node, 'lvl').map((level) => [
        Number(attribute(level, 'ilvl') ?? 0),
        { start: Number(attribute(kid(level, 'start'), 'val') ?? 1), how: attribute(kid(level, 'numFmt'), 'val') ?? 'decimal', words: attribute(kid(level, 'lvlText'), 'val') ?? '' }
      ])
    )
  for (const shape of kids(xml, 'abstractNum')) {
    shapes.set(attribute(shape, 'abstractNumId') ?? '', levelsIn(shape))
  }
  const lists = new Map<string, { levels: Map<number, Level>; shape: string }>()
  for (const list of kids(xml, 'num')) {
    const shape = attribute(kid(list, 'abstractNumId'), 'val') ?? ''
    const levels = new Map(shapes.get(shape))
    for (const over of kids(list, 'lvlOverride')) {
      const at = Number(attribute(over, 'ilvl') ?? 0)
      const own = levelsIn(over).get(at) ?? levels.get(at)
      const start = attribute(kid(over, 'startOverride'), 'val')
      if (own) {
        levels.set(at, start ? { ...own, start: Number(start) } : own)
      }
    }
    lists.set(attribute(list, 'numId') ?? '', { levels, shape: kids(list, 'lvlOverride').length > 0 ? `own ${attribute(list, 'numId')}` : shape })
  }
  const counts = new Map<string, number[]>()
  return (id, depth) => {
    const list = lists.get(id)
    const level = list?.levels.get(depth)
    if (!list || !level || level.how === 'none') {
      return id === '0' || !list ? null : ''
    }
    if (level.how === 'bullet') {
      return '•◦▪'[Math.min(depth, 2)]!
    }
    const now = counts.get(list.shape) ?? []
    counts.set(list.shape, now)
    now[depth] = (now[depth] ?? level.start - 1) + 1
    now.length = depth + 1
    return level.words.replace(/%([1-9])/g, (_all, at: string) => {
      const which = Number(at) - 1
      const other = list.levels.get(which)
      now[which] ??= other?.start ?? 1
      return counted(now[which], other?.how ?? 'decimal')
    })
  }
}

const EMU = 9_525

export function openWord(bytes: Uint8Array): WordText {
  const file = new PackedFile(bytes)
  const main = [...partLinks(file, '').values()].find(({ type }) => type === 'officeDocument')?.target ?? 'word/document.xml'
  const body = kid(readXml(file.text(main, PART)), 'body')
  if (!body) {
    throw new LumaFileTrouble('broken')
  }
  const links = partLinks(file, main)
  const part = (type: string): XmlNode => readXml(file.text([...links.values()].find((link) => link.type === type)?.target ?? '-', PART))
  const styleOf = stylesOf(part('styles'))
  const markOf = listsOf(part('numbering'))
  const pictures = new OfficePictures(file)
  let left = BLOCKS_MOST

  const runsIn = (node: XmlNode, style: Style, runs: (WordRun | WordPicture)[], turns = 0): void => {
    // Words of a field's own command, such as a link's address, are not for reading.
    let command = 0
    for (const child of node.kids) {
      if (child.name === 'r') {
        const mark = kid(child, 'fldChar')
        const kind = attribute(mark, 'fldCharType')
        command = kind === 'begin' ? command + 1 : kind === 'separate' || kind === 'end' ? Math.max(0, command - (kind === 'end' && command === 0 ? 0 : 1)) : command
        takeRun(child, style, runs, command > 0)
      } else if (['hyperlink', 'ins', 'smartTag', 'sdt', 'sdtContent', 'fldSimple', 'dir', 'bdo', 'moveTo'].includes(child.name) && turns < 40) {
        runsIn(child, style, runs, turns + 1)
      } else if (child.name === 'oMath' || child.name === 'oMathPara') {
        runs.push({ text: wordsIn(child), italic: true })
      }
    }
  }
  const wordsIn = (node: XmlNode): string => (node.name === 't' ? node.text : node.kids.map(wordsIn).join(''))
  const takeRun = (node: XmlNode, style: Style, runs: (WordRun | WordPicture)[], hidden: boolean): void => {
    const look = kid(node, 'rPr')
    if (on(kid(look, 'vanish')) || hidden) {
      return
    }
    const own = styleOf(attribute(kid(look, 'rStyle'), 'val'))
    const bold = on(kid(look, 'b')) ?? own.bold ?? style.bold
    const italic = on(kid(look, 'i')) ?? own.italic ?? style.italic
    const color = attribute(kid(look, 'color'), 'val')
    const raised = attribute(kid(look, 'vertAlign'), 'val')
    const shade = attribute(kid(look, 'shd'), 'fill')
    const run: Omit<WordRun, 'text'> = {
      ...(bold ? { bold } : {}),
      ...(italic ? { italic } : {}),
      ...(on(kid(look, 'u')) ? { underline: true } : {}),
      ...(on(kid(look, 'strike')) || on(kid(look, 'dstrike')) ? { strike: true } : {}),
      ...(on(kid(look, 'highlight')) || (shade && /^[0-9a-f]{6}$/i.test(shade) && !/^f{6}$/i.test(shade)) ? { marked: true } : {}),
      ...(color && /^[0-9a-f]{6}$/i.test(color) && !/^(?:0{6}|f{6})$/i.test(color) ? { color: `#${color}` } : {}),
      ...(raised === 'superscript' ? { raised: 'up' } : raised === 'subscript' ? { raised: 'down' } : {})
    }
    let text = ''
    const say = (): void => {
      if (text) {
        runs.push({ text, ...run })
      }
      text = ''
    }
    for (const child of node.kids) {
      if (child.name === 't') {
        text += child.text
      } else if (child.name === 'tab') {
        text += '\t'
      } else if (child.name === 'br' || child.name === 'cr') {
        text += attribute(child, 'type') === 'page' ? '' : '\n'
      } else if (child.name === 'noBreakHyphen') {
        text += '-'
      } else if (child.name === 'sym') {
        text += '•'
      } else if (child.name === 'drawing' || child.name === 'pict' || child.name === 'object' || child.name === 'AlternateContent') {
        say()
        picturesIn(child, runs)
      }
    }
    say()
  }
  const picturesIn = (node: XmlNode, runs: (WordRun | WordPicture)[], size: { width?: number; height?: number } = {}, turns = 0): void => {
    const extent = kid(node, 'extent')
    const own = extent ? { width: Math.round(Number(attribute(extent, 'cx')) / EMU), height: Math.round(Number(attribute(extent, 'cy')) / EMU) } : size
    if (node.name === 'blip' || node.name === 'imagedata') {
      const found = pictures.take(links.get(node.attributes[node.name === 'blip' ? 'r:embed' : 'r:id'] ?? attribute(node, 'embed') ?? '')?.target)
      if (found) {
        runs.push({ picture: found, ...own })
      } else {
        runs.push({ text: '［这里有一张图，这里画不出来］', italic: true })
      }
      return
    }
    // The same thing said twice, for old programs: once is enough.
    const choice = node.name === 'AlternateContent' ? (kid(node, 'Choice') ?? kid(node, 'Fallback')) : null
    for (const child of choice ? choice.kids : node.kids) {
      if (child.name === 'txbxContent') {
        for (const paragraph of kids(child, 'p')) {
          runsIn(paragraph, styleOf(undefined), runs)
          runs.push({ text: '\n' })
        }
      } else if (turns < 40) {
        picturesIn(child, runs, own, turns + 1)
      }
    }
  }

  const blocksIn = (node: XmlNode, turns = 0): WordBlock[] => {
    const blocks: WordBlock[] = []
    for (const child of node.kids) {
      if (left <= 0) {
        break
      }
      if (child.name === 'p') {
        left -= 1
        blocks.push(paragraph(child))
      } else if (child.name === 'tbl' && turns < 12) {
        left -= 1
        blocks.push(table(child, turns))
      } else if ((child.name === 'sdt' || child.name === 'sdtContent' || child.name === 'ins' || child.name === 'customXml') && turns < 40) {
        blocks.push(...blocksIn(child, turns + 1))
      }
    }
    return blocks
  }
  const paragraph = (node: XmlNode): WordBlock => {
    const look = kid(node, 'pPr')
    const style = styleOf(attribute(kid(look, 'pStyle'), 'val'))
    const runs: (WordRun | WordPicture)[] = []
    runsIn(node, style, runs)
    const outline = attribute(kid(look, 'outlineLvl'), 'val')
    const heading = style.heading ?? headingOf('', outline)
    const side = attribute(kid(look, 'jc'), 'val') ?? style.side
    const own = kid(look, 'numPr')
    const id = attribute(kid(own, 'numId'), 'val') ?? style.list?.id
    const depth = Number(attribute(kid(own, 'ilvl'), 'val') ?? style.list?.depth ?? 0)
    const mark = id && runs.length > 0 ? markOf(id, depth) : null
    return {
      is: 'text',
      runs,
      ...(heading === undefined ? {} : { heading }),
      ...(side === 'center' ? { side } : side === 'right' || side === 'end' ? { side: 'right' } : {}),
      ...(mark === null ? {} : { list: { depth: Math.min(depth, 8), mark } })
    }
  }
  const table = (node: XmlNode, turns: number): WordBlock => {
    type Cell = { blocks: WordBlock[]; span: number; down: number; fill?: string }
    const rows: { cells: Cell[] }[] = []
    // A cell that goes on downwards is said again in every row, as going on.
    const above = new Map<number, Cell>()
    for (const line of node.kids.flatMap((child) => (child.name === 'tr' ? [child] : child.name === 'sdt' ? kids(kid(child, 'sdtContent'), 'tr') : []))) {
      const cells: Cell[] = []
      let column = Number(attribute(kid(line, 'trPr', 'gridBefore'), 'val') ?? 0)
      for (const cell of line.kids.flatMap((child) => (child.name === 'tc' ? [child] : child.name === 'sdt' ? kids(kid(child, 'sdtContent'), 'tc') : []))) {
        const look = kid(cell, 'tcPr')
        const span = Math.max(1, Math.min(200, Number(attribute(kid(look, 'gridSpan'), 'val') ?? 1)))
        const merge = kid(look, 'vMerge')
        const up = above.get(column)
        if (merge && attribute(merge, 'val') !== 'restart' && up) {
          up.down += 1
        } else {
          const shade = attribute(kid(look, 'shd'), 'fill')
          const found: Cell = { blocks: blocksIn(cell, turns + 1), span, down: 1, ...(shade && /^[0-9a-f]{6}$/i.test(shade) && !/^f{6}$/i.test(shade) ? { fill: `#${shade}` } : {}) }
          cells.push(found)
          if (merge) {
            above.set(column, found)
          } else {
            above.delete(column)
          }
        }
        column += span
      }
      rows.push({ cells })
    }
    return { is: 'table', rows }
  }

  const blocks = blocksIn(body)
  return { blocks, pictures: pictures.taken, ...(left <= 0 ? { cut: true } : {}) }
}
