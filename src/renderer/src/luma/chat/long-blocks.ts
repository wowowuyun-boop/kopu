// 聊天里的长代码、长表格：多长才收、收了露几行，还有把长表格从一段回答里单独拿出来。
/** 多出来一两行就收没意思，所以「多长才收」和「露几行」是两个数。 */
export const CODE_MOST = 15
export const CODE_SHOWN = 10
export const TABLE_MOST = 8
/** luma.css 里收起来的表格也写着这个数。 */
export const TABLE_SHOWN = 6

export type LumaSegment = { text: string; /** A table too long to be shown whole. */ table?: { rows: number; title: string } }

const FENCE = /^\s*(?:```|~~~)/
const RULE = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/
const HEADING = /^\s*#{1,6}\s+(.+?)\s*#*\s*$/
const isRow = (line: string | undefined): boolean => line !== undefined && line.includes('|') && line.trim() !== ''

/** What a fence shows, without the line end the renderer adds. */
export const codeLines = (code: string): number => code.replace(/\r?\n$/, '').split('\n').length

type Table = { from: number; /** Past its last row. */ to: number; rows: number }

/** Every table that stands on its own lines, outside of code. */
function tablesIn(lines: readonly string[]): Table[] {
  const tables: Table[] = []
  let fenced = false
  for (let at = 0; at < lines.length; at += 1) {
    if (FENCE.test(lines[at]!)) {
      fenced = !fenced
      continue
    }
    if (fenced || !isRow(lines[at]) || !lines[at + 1]?.includes('-') || !lines[at + 1]!.includes('|') || !RULE.test(lines[at + 1]!)) {
      continue
    }
    let to = at + 2
    while (isRow(lines[to])) {
      to += 1
    }
    tables.push({ from: at, to, rows: to - at - 2 })
    at = to - 1
  }
  return tables
}

/** An answer in pieces, its long tables apart from the words around them. A short answer is one piece, as it came. */
export function cutLongTables(text: string): LumaSegment[] {
  const lines = text.split('\n')
  const long = tablesIn(lines).filter(({ rows }) => rows > TABLE_MOST)
  if (long.length === 0) {
    return [{ text }]
  }
  const pieces: LumaSegment[] = []
  const words = (from: number, to: number): void => {
    const said = lines.slice(from, to).join('\n').replace(/^\n+|\s+$/g, '')
    if (said) {
      pieces.push({ text: said })
    }
  }
  let done = 0
  for (const { from, to, rows } of long) {
    words(done, from)
    const heading = lines.slice(0, from).findLast((line) => HEADING.test(line))
    const title = heading ? HEADING.exec(heading)![1]!.replace(/[*_`]/g, '').trim() : ''
    pieces.push({ text: lines.slice(from, to).join('\n'), table: { rows, title: title.slice(0, 24) || '表格' } })
    done = to
  }
  words(done, lines.length)
  return pieces
}

/** The words of an answer alone, its code and tables left out. */
export function proseOf(text: string): string {
  const lines = text.replace(/^\s*(```|~~~)[\s\S]*?(?:^\s*\1.*$|$(?![\s\S]))/gm, '').split('\n')
  const inTable = new Set(tablesIn(lines).flatMap(({ from, to }) => Array.from({ length: to - from }, (_, at) => from + at)))
  return lines.filter((_, at) => !inTable.has(at)).join('\n').trim()
}

/** Code as Markdown, in a fence longer than any it holds. */
export function fenced(code: string, language: string): string {
  const most = Math.max(2, ...[...code.matchAll(/`{3,}/g)].map(([run]) => run.length))
  const fence = '`'.repeat(most + 1)
  return `${fence}${language}\n${code.replace(/\r?\n$/, '')}\n${fence}`
}
