import { expect, it } from 'vitest'
import type { NativeChatMessage } from '../../../../shared/native-chat/native-chat-types'
import { lumaRows, type LumaRow } from './chat-rows'
import { placeFiles } from './file-places'

const say = (role: 'user' | 'assistant', text: string, at: number, more: object = {}): NativeChatMessage =>
  ({ id: `m${at}`, role, timestamp: at, blocks: [{ type: 'text', text }], ...more }) as never
const step = (name: string, input: object, at: number): NativeChatMessage =>
  say('assistant', '', at, { blocks: [{ type: 'tool-call', name, input, state: 'completed' }] })
const HOME = 'C:\\d\\home\\orca\\projects\\Home\\'
const table = { path: `${HOME}表格.xlsx`, at: 30 }
const cards = (rows: readonly LumaRow[]) => rows.flatMap((row) => (row.kind === 'bot' ? [[row.text.slice(0, 5), ...row.files]] : []))
const place = (messages: NativeChatMessage[], files: { path: string; at: number }[], working = false) =>
  cards(placeFiles(lumaRows(messages, working), files, working, false))

// The owner's own case: a script made it in another folder, a command put it on record, and the words have it in bold.
const asked = [
  say('user', '帮我建一个表格', 1),
  say('assistant', '表里要放哪些内容？', 5),
  say('user', '就是让你做', 10),
  step('write', { file_path: `${HOME}make-table.js` }, 20),
  step('pwsh', { command: 'node make-table.js' }, 25),
  step('pwsh', { command: `orca luma deliver --summary '好了' --checked '看过' --file '${table.path}'` }, 30)
]

it('puts a card under the answer it came with, by the exact place on record', () => {
  const done = [...asked, say('assistant', '表格已经建好：**表格.xlsx**。点击「打开」就能看到。', 40)]
  expect(place(done, [table])).toEqual([['表里要放哪'], ['表格已经建', table.path]])
  // Said without naming it at all.
  expect(place([...asked, say('assistant', '做好了，你看看。', 40)], [table])).toEqual([['表里要放哪'], ['做好了，你', table.path]])
  // Said before it was put on record, and nothing after.
  expect(place([...asked.slice(0, 3), say('assistant', '这就做。', 12), ...asked.slice(3)], [table])).toEqual([['表里要放哪'], ['这就做。', table.path]])
  // Nothing said in that turn: the card stands by itself.
  expect(place(asked, [table])).toEqual([['表里要放哪'], ['', table.path]])
})

it('shows one card for one file, whatever else names it, and one for each time it was made anew', () => {
  const done = [...asked, say('assistant', '好了：表格.xlsx', 40)]
  expect(place(done, [table, { ...table, at: 31 }])).toEqual([['表里要放哪'], ['好了：表格', table.path]])
  const again = [...done, say('user', '加一列', 50), say('assistant', '加好了：`表格.xlsx`', 70)]
  expect(place(again, [table, { ...table, at: 60 }])).toEqual([['表里要放哪'], ['好了：表格', table.path], ['加好了：`', table.path]])
  // Two files of one name in two places are two files.
  expect(place([...asked, say('assistant', '另一份在 `D:\\别处\\表格.xlsx`', 40)], [table])[1]).toEqual(['另一份在 ', 'D:\\别处\\表格.xlsx', table.path])
})

it('waits for the answer while the turn runs, and leaves pages shown in the chat alone', () => {
  expect(place(asked, [table], true)).toEqual([['表里要放哪']])
  const page = { path: 'C:\\p\\chat-scratch\\ab\\meal-1.html', at: 5 }
  expect(place([say('user', '画一个', 1), say('assistant', '::orca-visual{file="meal-1.html"}', 9)], [page])).toEqual([['::orc']])
})
