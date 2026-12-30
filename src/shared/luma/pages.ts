import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

const name = () =>
  z
    .string()
    .trim()
    .min(1)
    .max(80)
    .refine((s) => !Object.hasOwn(Object.prototype, s) && s !== 'prototype')
const cells = () =>
  z.record(
    name(),
    z.union([z.string().max(4000), z.number().finite().min(-1e15).max(1e15), z.boolean(), z.null()])
  )
const row = () =>
  cells()
    .refine(
      (r) =>
        ['string', 'number'].includes(typeof r.id) &&
        name().safeParse(String(r.id)).success &&
        String(r.id).trim() === String(r.id) &&
        Object.keys(r).length <= 65
    )
    .transform((r): Row => ({ ...r, id: String(r.id) }))
/** A word it made up is left out, not the whole page. */
const block = () =>
  z
    .object({
      type: z.enum(['big', 'small', 'bars', 'groups', 'list', 'table', 'text', 'progress']),
      title: z.string().max(120).optional(),
      text: z.string().max(2000).optional(),
      op: z.enum(['sum', 'avg', 'count']).optional(),
      field: name().optional(),
      group: name().optional(),
      check: name().optional(),
      target: z.number().positive().optional(),
      unit: z.string().max(16).optional(),
      columns: z.array(name()).min(1).max(64).optional(),
      where: cells().optional()
    })
    .refine(
      (b) =>
        (!b.op || b.op === 'count' || b.field) && (!['bars', 'groups'].includes(b.type) || b.group)
    )

export const PagePatch = lazyZodSchema(() =>
  z
    .strictObject({
      id: name(),
      title: name().optional(),
      rev: z.number().int().positive().optional(),
      rows: z.array(row()).max(2000).optional(),
      blocks: z.array(block()).min(1).max(40).optional(),
      html: z.string().trim().min(1).max(64000).optional(),
      undo: z.boolean().optional()
    })
    .refine((p) => !(p.blocks && p.html) && (!p.undo || !(p.rows || p.blocks || p.html || p.title)))
)
export type PagePatch = z.infer<typeof PagePatch>
export type Block = NonNullable<PagePatch['blocks']>[number]
export type Cell = string | number | boolean | null
export type Row = Record<string, Cell> & { id: string }
export type Layout = { blocks: Block[] } | { html: string }
export type PageSummary = {
  botId: string
  id: string
  title: string
  rev: number
  size: number
  at: number
  auto: boolean
}
export type PageView = PageSummary & {
  layout: Layout
  rows: Row[]
  /** The version one step of undo goes to; 0: nothing left to take back. */
  back: number
  history: { at: number; by: string; rev: number }[]
}
/** An update that was not stored; `stamp` says which reply it came from. */
export type PageMiss = { botId: string; id: string; stamp: string; why: string }
export type PageFeed = { pages: PageSummary[]; current: PageView | null; missed: PageMiss[] }

const ref = () => ({
  botId: z.string().min(1).max(256),
  id: name(),
  rev: z.number().int().positive()
})
export const PageQuery = lazyZodSchema(() =>
  z.object({ botId: z.string().optional(), id: name().optional() })
)
export const PageEdit = lazyZodSchema(() =>
  z.union([
    z.strictObject({ ...ref(), row: row() }),
    z.strictObject({ ...ref(), restore: z.number().int().positive() }),
    z.strictObject({ ...ref(), undo: z.literal(true) })
  ])
)
export type PageEdit = z.infer<typeof PageEdit>
export const PageExport = lazyZodSchema(() =>
  z.object({ ...ref(), format: z.enum(['xlsx', 'md', 'csv']) })
)
export type PageExport = z.infer<typeof PageExport>

export type PageAsked = { patch: PagePatch | null; why: string }

function readPatch(json: string): PageAsked {
  if (json.length > 128000) return { patch: null, why: '内容太长' }
  try {
    const result = PagePatch.safeParse(
      JSON.parse(json, (key, value: unknown) => {
        if (key === '__proto__') throw new Error('invalid field')
        return value
      })
    )
    if (result.success) return { patch: result.data, why: '' }
    const issue = result.error.issues[0]
    const keys = issue && 'keys' in issue ? issue.keys.join('、') : ''
    return { patch: null, why: `不合写法的地方：${[...(issue?.path ?? []), keys].filter((k) => k !== '').join('.') || '整段'}` }
  } catch {
    return { patch: null, why: '不是完整的 JSON' }
  }
}

/** The words around the pages of a reply, and each page in it. One still arriving, or cut short, has no patch. */
export function pageReply(text: string): { words: string; pages: PageAsked[] } | null {
  const words: string[] = []
  const pages: PageAsked[] = []
  let rest = text
  for (;;) {
    const start = /^`{3}lumako-page[ \t]*\r?$/m.exec(rest)
    if (!start) break
    words.push(rest.slice(0, start.index))
    rest = rest.slice(start.index + start[0].length)
    // JSON has no line of its own that is only a fence.
    const end = /^`{3}[ \t]*\r?$/m.exec(rest)
    pages.push(end ? readPatch(rest.slice(0, end.index)) : { patch: null, why: '没写完' })
    rest = end ? rest.slice(end.index + end[0].length) : ''
  }
  if (!pages.length) return null
  words.push(rest)
  return { words: words.map((s) => s.trim()).filter(Boolean).join('\n\n'), pages }
}

/** The same on both sides of the wire for the same reply. */
export function pageStamp(patch: PagePatch): string {
  const text = JSON.stringify(patch)
  let sum = 0
  for (let i = 0; i < text.length; i++) sum = (Math.imul(sum, 31) + text.charCodeAt(i)) | 0
  return `${text.length}:${sum}`
}

export interface PageDataSource {
  read(): readonly Row[]
  upsert(changes: readonly Row[]): void
}

export class LocalTable implements PageDataSource {
  private readonly rows = new Map<string, Row>()
  read(): Row[] {
    return [...this.rows.values()]
  }
  upsert(changes: readonly Row[]): void {
    for (const row of changes) {
      this.rows.set(row.id, { ...this.rows.get(row.id), ...row })
    }
  }
}

/** A box nobody has ticked yet may not be in the row at all; it counts as not ticked. */
export function selectedRows(rows: Row[], where?: Block['where']): Row[] {
  const entries = Object.entries(where ?? {})
  return entries.length
    ? rows.filter((r) => entries.every(([k, v]) => (r[k] ?? (v === false ? false : null)) === v))
    : rows
}
/** NaN: there are rows, but none has a number there. Naming a column without saying how adds it up. */
export function aggregate(rows: Row[], { op, field }: Pick<Block, 'op' | 'field'>): number {
  if (op === 'count' || !field) return rows.length
  const numbers = rows.map((r) => r[field]).filter((v): v is number => typeof v === 'number')
  if (!numbers.length && (rows.length || op === 'avg')) return Number.NaN
  const sum = numbers.reduce((a, b) => a + b, 0)
  if (op !== 'avg') return Number(sum.toPrecision(15))
  const avg = sum / numbers.length
  return Number(Math.abs(avg) < 1 ? avg.toPrecision(3) : avg.toFixed(2))
}
/** What a part shows: its number, and for progress what that is out of (null: nothing to measure against). */
export function reckon(all: Row[], b: Block): { value: number; total: number | null } {
  const rows = selectedRows(all, b.where)
  const { check } = b
  const value = aggregate(check ? rows.filter((row) => row[check] === true) : rows, b)
  const whole = check ? rows : b.where ? all : null
  const total =
    b.target ??
    (b.op === 'avg' ? (b.unit?.trim() === '%' ? 100 : null) : whole ? aggregate(whole, b) : null)
  return { value, total: total !== null && total > 0 ? total : null }
}
/** Text of a page's own, with {{…}} worked out from the rows: a cell, or a sum, avg or count. */
export function filled(
  text: string,
  rows: readonly Row[],
  show: (value: Cell | undefined) => string = display
): string {
  return text.replace(/\{\{([^{}]{1,165})\}\}/g, (_, inside: string) => {
    const key = inside.trim()
    if (key === 'count') return show(rows.length)
    const calc = /^(sum|avg) +(.+)$/.exec(key)
    if (calc) return show(aggregate([...rows], { op: calc[1] === 'sum' ? 'sum' : 'avg', field: calc[2] }))
    // An id may hold a dot itself, as in 「v1.2」.
    for (let at = key.indexOf('.'); at > 0; at = key.indexOf('.', at + 1)) {
      const row = rows.find(({ id }) => id === key.slice(0, at).trim())
      if (row) return show(row[key.slice(at + 1).trim()])
    }
    return ''
  })
}
export function fieldsOf(rows: Row[], layout?: Layout): string[] {
  const keys = new Set(rows.flatMap((r) => Object.keys(r)))
  if (layout && 'blocks' in layout) {
    for (const b of layout.blocks) {
      for (const k of [
        ...(b.columns ?? []),
        b.check,
        b.group,
        b.field,
        ...Object.keys(b.where ?? {})
      ])
        if (k) keys.add(k)
    }
  }
  keys.delete('id')
  return [...keys]
}
export function display(v: Cell | undefined): string {
  return typeof v === 'number'
    ? Number.isNaN(v)
      ? '—'
      : v.toLocaleString('zh-CN', { maximumFractionDigits: 6 })
    : typeof v === 'boolean'
      ? v
        ? '是'
        : '否'
      : (v ?? '')
}
