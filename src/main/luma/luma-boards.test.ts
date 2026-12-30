import { mkdtempSync, renameSync, mkdirSync, rmdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { unzipSync, strFromU8 } from 'fflate'
import {
  aggregate,
  display,
  filled,
  pageReply,
  pageStamp,
  reckon,
  selectedRows,
  type PageView,
  type Row
} from '../../shared/luma/pages'
import type { TurnEndedRows } from '../native-chat/agent-session-wire/structured-agent-session-turn-context'
import { editPage, forgetPageNote, pageFeed, pageNote, settlePage } from './luma-boards'
import { pageBytes } from './luma-page-export'

const profile = vi.hoisted(() => ({ folder: '' }))
vi.mock('../orca-profiles/profile-storage-paths', () => ({
  getProfileUserDataPath: () => (profile.folder ||= mkdtempSync(join(tmpdir(), 'luma-pages-')))
}))

const fenced = (page: unknown): string =>
  '```lumako-page\n' + (typeof page === 'string' ? page : JSON.stringify(page)) + '\n```'
let turns = 0
const reply = (botId: string, ...texts: string[]): Promise<void> => {
  turns += 1
  const row = (role: string, text: string, at: number): unknown => ({
    itemId: `${turns}-${at}`,
    body: { kind: 'message', role, blocks: [{ type: 'text', text }] }
  })
  const items = [row('user', '做个页面', 0), ...texts.map((text, at) => row('assistant', text, at + 1))]
  return settlePage(botId, 'session', Promise.resolve({ items } as unknown as TurnEndedRows))
}

it('accepts a complete update only and has no way to name another Bot or write an object cell', () => {
  const message = (json: string) => '完成\n```lumako-page\n' + json + '\n```'
  const text = message('{"id":"p","rows":[{"id":"1","时长":2}]}')
  expect(pageReply(text)?.pages[0]?.patch?.rows).toEqual([{ id: '1', 时长: 2 }])
  expect(pageReply(text.slice(0, -1))?.pages[0]?.patch).toBeNull()
  for (const json of [
    '{"id":"p","botId":"x"}',
    '{"id":"p","rows":[{"id":"r","x":{}}]}',
    '{"id":"p","rows":[{"id":"r","__proto__":"x"}]}'
  ]) {
    expect(pageReply(message(json))?.pages[0]?.patch).toBeNull()
  }
})

it('keeps identifiers, literal formula-like text and numeric values distinct on export', () => {
  const page: PageView = {
    botId: 'b',
    id: 'p',
    title: '资料',
    rev: 1,
    size: 2,
    at: 1,
    auto: false,
    back: 0,
    layout: { blocks: [{ type: 'table' }] },
    history: [],
    rows: [
      { id: 'a', 编号: '001', 值: 4, 备注: '=1+2' },
      { id: 'b', 值: 6, 备注: 'a|b' }
    ]
  }
  expect(aggregate(page.rows, { op: 'avg', field: '值' })).toBe(5)
  const sheet = strFromU8(unzipSync(pageBytes(page, 'xlsx'))['xl/worksheets/sheet1.xml']!)
  expect(sheet).toContain('>001</t>')
  expect(sheet).toContain('>=1+2</t>')
  expect(sheet).toContain('<v>4</v>')
  expect(sheet).not.toContain('<f>')
  expect(pageBytes(page, 'csv').toString()).toContain("'=1+2")
  expect(pageBytes(page, 'md').toString()).toContain('a\\|b')
})

it('reads words after a page, two pages, number ids and a made-up word in a block', () => {
  const block = { type: 'big', 颜色: '红' }
  const said = pageReply(
    `先\n${fenced({ id: 'a', title: '甲', rows: [{ id: 1 }], blocks: [block] })}\n中\n${fenced({ id: 'b' })}\n后`
  )
  expect(said?.words).toBe('先\n\n中\n\n后')
  expect(said?.pages.map(({ patch }) => patch?.id)).toEqual(['a', 'b'])
  expect(said?.pages[0]?.patch?.rows).toEqual([{ id: '1' }])
  expect(said?.pages[0]?.patch?.blocks).toEqual([{ type: 'big' }])
})

it('works the numbers out from the rows', () => {
  const rows: Row[] = [
    { id: '1', 完成: true, 工时: 3 },
    { id: 'v1.2', 工时: 5 }
  ]
  expect(selectedRows(rows, { 完成: false })).toHaveLength(1)
  expect(aggregate(rows, { field: '工时' })).toBe(8)
  expect(aggregate([{ id: '1', a: 0.1 }, { id: '2', a: 0.2 }], { op: 'sum', field: 'a' })).toBe(0.3)
  expect(display(aggregate([{ id: '1', a: '3天' }], { op: 'sum', field: 'a' }))).toBe('—')
  expect(reckon(rows, { type: 'progress', check: '完成' })).toEqual({ value: 1, total: 2 })
  expect(reckon(rows, { type: 'progress', check: '完成', op: 'sum', field: '工时' })).toEqual({ value: 3, total: 8 })
  expect(reckon(rows, { type: 'progress', op: 'avg', field: '工时', unit: '%' })).toEqual({ value: 4, total: 100 })
  expect(filled('{{ sum 工时 }} {{v1.2.工时}} {{count}}', rows)).toBe('8 5 2')
})

it('undoes one step further each time, and takes a restore back', async () => {
  const at = { botId: 'undo', id: 'p' }
  await reply('undo', fenced({ id: 'p', title: '项目', rev: 1, rows: [{ id: '1', 工时: 3 }], blocks: [{ type: 'table' }] }))
  await editPage({ ...at, rev: 1, row: { id: '1', 工时: 4 } })
  await editPage({ ...at, rev: 2, row: { id: '1', 工时: 5 } })
  expect((await editPage({ ...at, rev: 3, undo: true })).rows[0]?.工时).toBe(4)
  const first = await editPage({ ...at, rev: 4, undo: true })
  expect([first.rows[0]?.工时, first.back]).toEqual([3, 0])
  await expect(editPage({ ...at, rev: 5, undo: true })).rejects.toThrow()
  expect((await editPage({ ...at, rev: 5, restore: 3 })).rows[0]?.工时).toBe(5)
  expect((await editPage({ ...at, rev: 6, undo: true })).rows[0]?.工时).toBe(3)
})

it('tells the Bot what the owner changed by hand and what was not stored', async () => {
  const made = { id: 'p', title: '项目', rows: [{ id: '1', 工时: 3 }], blocks: [{ type: 'table' }] }
  await reply('note', fenced(made), '都好了')
  await editPage({ botId: 'note', id: 'p', rev: 1, row: { id: '1', 工时: 6 } })
  const note = await pageNote('session', 'note')
  expect(note?.text).toContain('"工时":6')
  note?.given()
  expect((await pageNote('session', 'note'))?.text).not.toContain('工时')
  forgetPageNote('session')
  expect((await pageNote('session', 'note'))?.text).toContain('"工时":6')

  const old = { id: 'p', rev: 1, rows: [{ id: '1', 工时: 99 }] }
  await reply('note', fenced(old))
  const { current, missed } = await pageFeed({ botId: 'note', id: 'p' })
  expect(current?.rows[0]?.工时).toBe(6)
  expect(missed.map(({ stamp }) => stamp)).toEqual([pageStamp(pageReply(fenced(old))!.pages[0]!.patch!)])
  await reply('note', fenced({ ...old, rev: 2 }))
  expect((await pageFeed({ botId: 'note', id: 'p' })).missed).toEqual([])
})

it('is still there after a restart', async () => {
  await reply('again', fenced({ id: 'p', title: '项目', rows: [{ id: '1', 工时: 3 }], blocks: [{ type: 'table' }] }))
  await editPage({ botId: 'again', id: 'p', rev: 1, row: { id: '1', 工时: 7 } })
  vi.resetModules()
  const fresh = await import('./luma-boards')
  expect((await fresh.pageFeed({ botId: 'again', id: 'p' })).current?.rows[0]?.工时).toBe(7)
  expect((await fresh.editPage({ botId: 'again', id: 'p', rev: 2, undo: true })).rows[0]?.工时).toBe(3)
})

it('reports a durable write failure without replacing the last saved rows', async () => {
  const at = { botId: 'write-failure', id: 'p' }
  await reply(at.botId, fenced({ id: 'p', title: '项目', rows: [{ id: '1', 工时: 3 }], blocks: [{ type: 'table' }] }))
  const file = join(profile.folder, 'luma', 'pages.json')
  const backup = file + '.fixture-backup'
  renameSync(file, backup)
  mkdirSync(file)
  try {
    await reply(at.botId, fenced({ id: 'p', rev: 1, rows: [{ id: '1', 工时: 9 }] }))
    const { current, missed } = await pageFeed(at)
    expect(current?.rows[0]?.工时).toBe(3)
    expect(missed[0]?.why).toContain('保存失败')
    expect((await pageNote('write-failure-session', at.botId))?.text).toContain('保存失败')
  } finally {
    rmdirSync(file)
    renameSync(backup, file)
  }
})
