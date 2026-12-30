import { expect, it, vi } from 'vitest'
import { riskOfCommand, isOwnCommand } from '../../../../../luma/guard/guard-core.mjs'
import type { RpcContext } from '../core'

vi.mock('../core', () => ({
  defineMethod: (method: unknown) => method,
  notShared: () => ({}),
  InvalidArgumentError: class InvalidArgumentError extends Error {}
}))
vi.mock('../../../luma/luma-store', () => ({
  LumaError: class LumaError extends Error {
    constructor(_code: string, message: string) {
      super(message)
    }
  }
}))
const tally = {
  lookTally: vi.fn(() => Promise.resolve({ lines: ['一共 28'] })),
  pressTally: vi.fn(() => Promise.resolve({ done: true })),
  readTally: vi.fn(() => Promise.resolve({ today: '2026-12-26', matters: [] })),
  writeTally: vi.fn((): Promise<{ lines: string[] }> => Promise.resolve({ lines: ['记下了'] }))
}
vi.mock('../../../luma/luma-tally', () => tally)
const { LUMA_TALLY_METHODS } = await import('./luma-tally')
const { LumaError } = await import('../../../luma/luma-store')
const { InvalidArgumentError } = await import('../core')

const context = (kind: string | undefined, more = {}) => ({ caller: kind && { kind }, runtime: {}, ...more }) as unknown as RpcContext
const call = async (name: string, params: object, from: RpcContext): Promise<unknown> =>
  (LUMA_TALLY_METHODS.find((method) => method.name === name) as unknown as { handler: (params: object, context: RpcContext) => unknown }).handler(params, from)

it('opens the window\'s two ways in to the owner alone', async () => {
  for (const from of [context('agent'), context('local-cli'), context('paired'), context(undefined), context('desktop', { plugin: { id: 'x' } })]) {
    await expect(call('luma.tally.read', { botId: 'a' }, from)).rejects.toThrow('只有主人')
    await expect(call('luma.tally.press', { do: 'undo', botId: 'a', id: 'T1' }, from)).rejects.toThrow('只有主人')
  }
  expect(tally.pressTally).not.toHaveBeenCalled()
  expect(await call('luma.tally.press', { do: 'undo', botId: 'a', id: 'T1' }, context('desktop'))).toEqual({ done: true })
})

it('tells the Bot in plain words why something was not kept', async () => {
  tally.writeTally.mockImplementationOnce(() => Promise.reject(new LumaError('x', '主人这句话里没有 9 这个数')))
  const failed = await call('luma.tally.write', {}, context('agent')).catch((error: unknown) => error)
  expect(failed).toBeInstanceOf(InvalidArgumentError)
  expect(failed).toHaveProperty('message', '主人这句话里没有 9 这个数')
  expect(await call('luma.tally.write', {}, context('agent'))).toEqual({ lines: ['记下了'] })
})

it('asks the owner nothing about these commands, and still about whatever is tied on to them', () => {
  const plain = [
    "orca luma tally add --in '记账' --item '打印;28;办公' --item '快递;35;交通;昨天' --new --as sum --unit '元'",
    "orca luma tally add --in '待办' --word '删除旧文件'",
    'orca luma tally change T3 --num 26',
    'orca luma tally undo T3,T4 --change',
    'orca luma tally back T3',
    "orca luma tally set --in '记账' --limit 3000 --per month",
    "orca luma tally sum --in 记账 --when '2026-12-01~2026-12-15' --by kind",
    'orca luma tally list'
  ]
  for (const script of plain) {
    expect([script, isOwnCommand(script), isOwnCommand(script, { powershell: true }), riskOfCommand(script)]).toEqual([script, true, true, null])
  }
  for (const tied of ['; Remove-Item x', ' | iex', ' > x.txt', ' && del x', ' $(del x)', '\ndel x', ' `x`']) {
    expect([tied, isOwnCommand(`orca luma tally list${tied}`), isOwnCommand(`orca luma tally list${tied}`, { powershell: true })]).toEqual([tied, false, false])
  }
  expect(isOwnCommand('orca luma tally wipe')).toBe(false)
  expect(isOwnCommand("orca luma tally add --in 'a & del b' --word 'c'")).toBe(false)
})
