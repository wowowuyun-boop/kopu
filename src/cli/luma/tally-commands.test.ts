import { beforeEach, expect, it, vi } from 'vitest'
import { LumaTallyLook, LumaTallyWrite } from '../../shared/luma/tally/tally-contract'
import { REPEATED_FLAG_SEPARATOR } from '../arguments/args'
import { LUMA_TALLY_SPECS } from '../specs/luma-tally'
import { itemOf, LUMA_TALLY_HANDLERS } from './tally-commands'

vi.mock('../automations/automation-caller-chat', () => ({ callerChat: () => ({ callerSessionId: 's' }) }))
const printed: string[] = []
vi.mock('../output/command-result-output', () => ({ printResult: (result: { result: object }, _json: boolean, words: (value: object) => string) => printed.push(words(result.result)) }))

const sent: [string, unknown][] = []
/** What the backend would take out of it: the command's words must pass its own check. */
async function run(command: string, flags: Record<string, string | string[] | true>): Promise<unknown> {
  sent.length = 0
  const client = {
    call: (method: string, params: unknown) => {
      sent.push([method, params])
      return Promise.resolve({ result: { lines: ['好', '了'] } })
    }
  }
  await LUMA_TALLY_HANDLERS[`luma tally ${command}`]!({ client, flags: new Map(Object.entries(flags).map(([name, value]) => [name, Array.isArray(value) ? value.join(REPEATED_FLAG_SEPARATOR) : value])), cwd: '', json: false } as never)
  const [[method, params]] = sent as [[string, unknown]]
  return (method === 'luma.tally.look' ? LumaTallyLook : LumaTallyWrite).parse(params)
}
beforeEach(() => void (printed.length = 0))

it('has a handler for every command it names', () => {
  expect(LUMA_TALLY_SPECS.map(({ path }) => path.join(' ')).toSorted()).toEqual(Object.keys(LUMA_TALLY_HANDLERS).toSorted())
})

it('reads the cells of an entry, with a number and without', () => {
  expect(itemOf('打印;28;办公;昨天', true)).toEqual({ name: '打印', num: '28', kind: '办公', day: '昨天' })
  expect(itemOf(' 打印 ； 28 ', true)).toEqual({ name: '打印', num: '28' })
  expect(itemOf('打印;28;;昨天', true)).toEqual({ name: '打印', num: '28', day: '昨天' })
  expect(itemOf('打印', true)).toEqual({ name: '打印' })
  expect(itemOf('交周报;;明天', false)).toEqual({ name: '交周报', day: '明天' })
  expect(() => itemOf('a;1;b;c;d', true)).toThrow('多了几格')
  expect(() => itemOf('a;b;c;d', false)).toThrow('多了几格')
})

it('passes each command on as the backend takes it', async () => {
  expect(await run('add', { in: '记账', item: ['打印;28', '快递;35;交通;昨天'], new: true, as: 'sum', unit: '元' })).toEqual({
    do: 'add', callerSessionId: 's', matter: '记账', fresh: { how: 'sum' }, unit: '元',
    items: [{ name: '打印', num: '28' }, { name: '快递', num: '35', kind: '交通', day: '昨天' }]
  })
  expect(printed).toEqual([expect.stringMatching(/^好\n了\n.*主人没问就不用报/)])
  expect(await run('add', { in: '待办', word: ['交周报'] })).toMatchObject({ items: [{ name: '交周报' }] })
  expect(await run('change', { id: 't3', num: '26' })).toEqual({ do: 'change', callerSessionId: 's', id: 't3', num: '26' })
  expect(await run('change', { id: 'T3', open: true })).toMatchObject({ done: false })
  expect(await run('undo', { id: 'T3，T4' })).toMatchObject({ do: 'undo', ids: ['T3', 'T4'] })
  expect(await run('undo', { id: 'T3', change: true })).toMatchObject({ do: 'unchange' })
  expect(await run('back', { id: 'T3' })).toMatchObject({ do: 'back' })
  expect(await run('set', { in: '记账', limit: '3000', per: 'month' })).toMatchObject({ do: 'set', matter: '记账', limit: '3000', per: 'month' })
  expect(await run('sum', { in: '记账', when: '这个月', by: 'kind', bot: '账本' })).toEqual({ callerSessionId: 's', show: 'sum', matter: '记账', when: '这个月', by: 'kind', bot: '账本' })
  expect(await run('list', {})).toEqual({ callerSessionId: 's', show: 'list' })
})

it('stops a half-written one before it goes anywhere', async () => {
  const half: [string, Parameters<typeof run>[1], string][] = [
    ['add', { in: '记账' }, '写明记什么'],
    ['add', { in: '记账', item: ['打印;28'], word: ['x'] }, '两种不混着写'],
    ['add', { in: '记账', item: ['打印;28'], new: true }, '写明 --as'],
    ['add', { in: '记账', item: ['打印;28'], as: 'sum' }, '和 --new 一起写'],
    ['add', { in: '记账', item: ['打印;28'], new: true, as: 'total' }, '只能是'],
    ['change', { id: 'T3', done: true, open: true }, '只能写一个'],
    ['sum', { by: 'year' }, '只能是']
  ]
  for (const [command, flags, why] of half) {
    await expect((async () => run(command, flags))(), why).rejects.toThrow(why)
    expect(sent).toEqual([])
  }
  await expect(run('undo', { id: 'J3' })).rejects.toThrow('编号是 T 加数字')
})
