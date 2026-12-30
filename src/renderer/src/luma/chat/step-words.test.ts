import { expect, it } from 'vitest'
import type { NativeChatMessage } from '../../../../shared/native-chat/native-chat-types'
import type { NativeChatSettledTurns } from '../../../../shared/native-chat/transcript/turns/native-chat-turn-status'
import type { LumaRow } from './chat-rows'
import { planPlace, runningTurn, stepLines, tookWords } from './step-words'
import { placeTook } from './took-rows'

let n = 0
const did = (name: string, input: object, state = 'completed') =>
  ({ id: `s${(n += 1)}`, role: 'assistant', blocks: [{ type: 'tool-call', name, input, state }] }) as unknown as NativeChatMessage
const page = (url: string) => did('web_fetch', { url })
const search = () => did('web_search', { queries: ['壶'] })
const says = (messages: NativeChatMessage[], more?: Parameters<typeof stepLines>[1]): string[] =>
  stepLines(messages, more).map(({ before, what, after }) => `${before} ${what} ${after}`.trim())

it('puts the same kinds together, a page or file counted once', () => {
  const steps = [search(), page('https://a.cn/1'), page('https://a.cn/1#b'), page('https://a.cn/2'), search(), did('write', { file_path: 'C:\\x\\竞品.xlsx' }), did('edit', { file_path: 'C:/x/竞品.xlsx' })]
  expect(says(steps)).toEqual(['搜索 2 次', '查看网页 2 个', '写入 竞品.xlsx'])
  expect(says([...steps, did('write', { file_path: 'C:/x/结论.md' })])[2]).toBe('写入 2 个文件')
})

it('leaves out what still runs, what failed and the plan itself', () => {
  const lost = { id: 'f', role: 'assistant', blocks: [{ type: 'tool-call', name: 'write', input: { path: 'a' }, callId: 'c' }, { type: 'tool-result', callId: 'c', output: '', isError: true }] } as unknown as NativeChatMessage
  expect(says([did('write', { path: 'b' }, 'running'), did('web_fetch', { url: 'https://a.cn' }, 'failed'), did('todo_write', { todos: [] }), lost])).toEqual([])
})

it('never takes more than five lines, and counts every step in them', () => {
  const steps = [search(), page('https://a.cn'), did('read', { path: 'a' }), did('glob', {}), did('write', { path: 'b' }), did('generate_image', {}), did('pwsh', { command: 'x' })]
  expect(says(steps)).toEqual(['搜索 1 次', '查看 a.cn', '读取 a', '查找文件 1 次', '其他操作 3 次'])
  expect(says(steps, { most: 4 })).toHaveLength(4)
})

it('says so when earlier steps are not at hand', () => {
  expect(says([page('https://a.cn')], { partial: true })).toEqual(['查看网页 1 个以上'])
})

it('tells the place in the Bot’s own list, and nothing without one', () => {
  const list = (...statuses: string[]) => did('todo_write', { todos: statuses.map((status, at) => ({ content: `第${at}步`, status })) })
  expect(planPlace([search()])).toBeNull()
  expect(planPlace([list('completed', 'in_progress', 'pending')])).toEqual({ at: 2, total: 3, title: '第1步' })
  expect(planPlace([list('in_progress', 'pending'), list('completed', 'pending')])).toMatchObject({ at: 2, total: 2 })
  expect(planPlace([list('completed', 'completed')])).toBeNull()
  expect(planPlace([list('pending'), did('todo_write', { todos: [] })])).toBeNull()
})

const user = (id: string) => ({ id, role: 'user', blocks: [] }) as unknown as NativeChatMessage

it('counts from what opened the turn, not from words added halfway', () => {
  const [a, b, c] = [search(), page('https://a.cn'), search()]
  const settled: NativeChatSettledTurns = new Map([['u1', { startedAt: 1, workedSeconds: 5 }], ['u2', null]])
  expect(runningTurn([user('u1'), a, user('u2'), b, user('added'), c], settled)).toEqual({ messages: [b, user('added'), c], whole: true })
  expect(runningTurn([b], settled)).toEqual({ messages: [b], whole: false })
})

it('leaves the time above a long answer only', () => {
  const settled: NativeChatSettledTurns = new Map([['u1', { startedAt: 1, workedSeconds: 29 }], ['u2', { startedAt: 1, workedSeconds: 580 }], ['u3', null]])
  const answer = (id: string) => ({ id, role: 'assistant', blocks: [] }) as unknown as NativeChatMessage
  const messages = [user('u1'), answer('b1'), user('u2'), search(), answer('b2'), user('u3'), answer('b3')]
  const row = (kind: string, key: string) => ({ kind, key, at: 1 }) as unknown as LumaRow
  const rows = [row('me', 'u1'), row('bot', 'b1'), row('me', 'u2'), row('job', 'j'), row('bot', 'b2'), row('me', 'u3'), row('bot', 'b3')]
  const placed = placeTook(rows, messages, settled)
  expect(placed.map(({ key }) => key)).toEqual(['u1', 'b1', 'u2', 'took:u2', 'j', 'b2', 'u3', 'b3'])
  expect(placed[3]).toMatchObject({ kind: 'took', seconds: 580 })
})

it('writes time so that it does not jump about', () => {
  expect([45, 134, 482, 3905].map(tookWords)).toEqual(['45 秒', '2 分 14 秒', '8 分 02 秒', '1 小时 05 分 05 秒'])
})
