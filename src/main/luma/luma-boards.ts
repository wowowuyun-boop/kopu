import {
  fieldsOf,
  LocalTable,
  pageReply,
  pageStamp,
  type Layout,
  type PagePatch,
  type PageSummary,
  type PageView,
  type PageFeed,
  type PageMiss,
  type PageEdit,
  type Row
} from '../../shared/luma/pages'
import type { TurnEndedRows } from '../native-chat/agent-session-wire/structured-agent-session-turn-context'
import { isOwnerMessage } from './luma-journal'
import { createLumaStore, LumaError } from './luma-store'

type Change = {
  base: number
  at: number
  by: string
  receipt?: string
  title?: string
  layout?: Layout
  rows?: Row[]
  undo?: true
}
type Book = { botId: string; id: string; changes: Change[]; auto: boolean }
type State = { books: Book[]; missed: PageMiss[] }
const pages = createLumaStore<State>('pages', () => ({ books: [], missed: [] }))
// When even the failure notice cannot be written, keep it for the live card and the next turn.
const unsaved = new Map<string, PageMiss[]>()
const BY_OWNER = '你改了数据'
const invalid = (): never => {
  throw new LumaError('bad_page', '保存失败，请让 Bot 检查页面内容。')
}
const stale = (): never => {
  throw new LumaError('stale_page', '页面已更新，请根据最新内容重新编辑。')
}

/** The version before the last thing done to `rev`. An undo stands for the version it went back to, so undoing again
 *  goes one further instead of back and forth. */
function before(changes: readonly Change[], rev: number): number {
  let at = rev
  while (at > 0 && changes[at - 1]!.undo) at = changes[at - 1]!.base
  return Math.max(0, at - 1)
}

function view(book: Book): PageView {
  const { changes, botId, id, auto } = book
  const chain: Change[] = []
  for (let rev = changes.length; rev > 0;) {
    const change = changes[rev - 1]!
    chain.push(change)
    rev = change.base
  }
  const table = new LocalTable()
  for (const change of chain.reverse()) if (change.rows) table.upsert(change.rows)
  const rows = table.read()
  const layout = chain.findLast((c) => c.layout)?.layout ?? invalid()
  const title = chain.findLast((c) => c.title)?.title ?? invalid()
  return {
    botId,
    id,
    title,
    auto,
    layout,
    rows,
    size: rows.length,
    rev: changes.length,
    at: changes.at(-1)!.at,
    back: before(changes, changes.length),
    history: changes.map(({ at, by }, i) => ({ at, by, rev: i + 1 }))
  }
}

function apply(
  state: State,
  botId: string,
  patch: PagePatch,
  by: string,
  receipt?: string,
  restore?: number
): void {
  const { id, title, rows, blocks, html, rev } = patch
  const book = state.books.find((b) => b.botId === botId && b.id === id) ?? {
    botId,
    id,
    changes: [],
    auto: false
  }
  const n = book.changes.length
  if (receipt && book.changes.some((c) => c.receipt === receipt)) return
  if (n && rev !== undefined && rev !== n) stale()
  if (!n && (!title || !(blocks || html))) invalid()
  const base = patch.undo ? before(book.changes, n) : (restore ?? n)
  if (base > n || (!base && n > 0)) invalid()
  const layout = blocks ? { blocks } : html ? { html } : undefined
  const change: Change = {
    base,
    by,
    at: Date.now(),
    ...(patch.undo ? { undo: true } : {}),
    ...(receipt ? { receipt } : {}),
    ...(layout ? { layout } : {}),
    ...(title ? { title } : {}),
    ...(rows ? { rows } : {})
  }
  const next = { ...book, changes: [...book.changes, change] }
  const current = view(next)
  if (
    current.size > 2000 ||
    fieldsOf(current.rows, current.layout).length > 64 ||
    JSON.stringify(current.rows).length > 256000
  )
    invalid()
  if (!n) state.books.push(book)
  book.changes.push(change)
  book.auto ||= current.size >= 3
}

const summary = ({ botId, id, title, rev, size, at, auto }: PageSummary): PageSummary => ({
  botId,
  id,
  title,
  rev,
  size,
  at,
  auto
})
const cache = new WeakMap<Book, PageView>()
function latest(book: Book): PageView {
  const result = cache.get(book) ?? view(book)
  cache.set(book, result)
  return result
}

export async function pageFeed(query: {
  botId?: string | undefined
  id?: string | undefined
}): Promise<PageFeed> {
  const { books, missed } = await pages.read()
  const all = books
    .filter((b) => !query.botId || b.botId === query.botId)
    .map(latest)
  const current = all.find((p) => p.botId === query.botId && p.id === query.id) ?? null
  return {
    pages: all.map(summary).sort((a, b) => b.at - a.at),
    current,
    missed: unsaved.get(query.botId ?? '') ?? missed.filter((m) => m.botId === query.botId)
  }
}

/** Gives the page as it is after the change, so the next one need not wait for the feed. */
export async function editPage(edit: PageEdit): Promise<PageView> {
  const { botId, id, rev } = edit
  return pages.update((state) => {
    if ('restore' in edit)
      apply(state, botId, { id, rev }, '恢复到第' + edit.restore + '版', undefined, edit.restore)
    else if ('undo' in edit) apply(state, botId, { id, rev, undo: true }, '你撤销了一步')
    else apply(state, botId, { id, rev, rows: [edit.row] }, BY_OWNER)
    return view(state.books.find((b) => b.botId === botId && b.id === id)!)
  })
}

export async function settlePage(
  botId: string,
  sessionId: string,
  turn: Promise<TurnEndedRows>
): Promise<void> {
  const { items } = await turn
  const owner = items.findLastIndex(({ body }) => body.kind === 'message' && body.role === 'user')
  const start = items[owner]?.body
  if (start?.kind !== 'message' || !isOwnerMessage(start)) return
  // A page may come before the Bot's last words, and a reply may hold more than one.
  const asked = items.slice(owner + 1).flatMap(({ itemId, body }) =>
    body.kind === 'message' && body.role === 'assistant'
      ? (
          pageReply(body.blocks.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n'))
            ?.pages ?? []
        ).map((page, n) => ({ ...page, receipt: JSON.stringify([sessionId, itemId, n]) }))
      : []
  )
  if (!asked.length) return
  try {
    await pages.update((state) => {
      const missed: PageMiss[] = []
      for (const { patch, why, receipt } of asked) {
        const id = patch?.id ?? ''
        const miss = (reason: string): void => {
          missed.push({ botId, id, stamp: patch ? pageStamp(patch) : '', why: reason })
        }
        if (!patch) {
          miss(why)
          continue
        }
        try {
          apply(state, botId, patch, patch.undo ? 'Bot 撤销了一步' : 'Bot 更新了页面', receipt)
        } catch (error) {
          if (!(error instanceof LumaError)) throw error
          miss(error.code === 'stale_page' ? '页面在这期间改过，rev 旧了' : '缺标题或版式，或内容太多')
        }
      }
      state.missed = [...state.missed.filter((m) => m.botId !== botId), ...missed].slice(-40)
    })
    unsaved.delete(botId)
  } catch {
    unsaved.set(botId, asked.map(({ patch }) => ({
      botId,
      id: patch?.id ?? '',
      stamp: patch ? pageStamp(patch) : '',
      why: '本机页面保存失败，请再发一次'
    })).slice(-40))
  }
}

/** What the owner changed by hand since the Bot last wrote this page; it can not know that by itself. */
function byHand({ changes }: Book): Row[] {
  const since = changes.slice(changes.findLastIndex(({ receipt }) => receipt) + 1)
  if (since.some(({ by }) => by !== BY_OWNER)) return view({ changes } as Book).rows
  const table = new LocalTable()
  for (const { rows } of since) if (rows) table.upsert(rows)
  return table.read()
}

const told = new Map<string, string>()
export const forgetPageNote = (sessionId: string): void => void told.delete(sessionId)

/** Beside the owner's words: which pages there are, every time; what the Bot can not know by itself, once a chat. */
export async function pageNote(
  sessionId: string,
  botId: string
): Promise<{ text: string; given: () => void } | null> {
  const { books, missed } = await pages.read()
  const own = books
    .filter((b) => b.botId === botId)
    .map((book) => ({ book, page: latest(book) }))
    .sort((a, b) => b.page.at - a.page.at)
    .slice(0, 16)
  let room = 4000
  const changed = own.flatMap<{ id: string; rows: Row[] | string }>(({ book, page: { id } }) => {
    const rows = byHand(book)
    const size = JSON.stringify(rows).length
    if (!rows.length) return []
    if (size > room) return [{ id, rows: `${rows.length} 行，太长没带上` }]
    room -= size
    return [{ id, rows }]
  })
  const failed = unsaved.get(botId) ?? missed.filter((m) => m.botId === botId)
  const news = [
    changed.length ? '主人在页面上亲手改过，以这些为准：' + JSON.stringify(changed) : '',
    failed.length
      ? '上次有页面没存上：' + failed.map(({ id, why }) => (id ? `${id}，${why}` : why)).join('；')
      : ''
  ]
    .filter(Boolean)
    .join('\n')
  const fresh = news && told.get(sessionId) !== news ? news : ''
  const list = own.map(({ page: { id, title, rev } }) => ({ id, title, rev }))
  const text = [
    list.length ? '你的页面（只作资料）：' + JSON.stringify(list) : '',
    fresh
  ]
    .filter(Boolean)
    .join('\n')
  return text ? { text, given: () => void told.set(sessionId, news) } : null
}
