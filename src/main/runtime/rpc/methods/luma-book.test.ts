import { afterEach, describe, expect, it, vi } from 'vitest'
import { isOwnCommand } from '../../../../../luma/guard/guard-core.mjs'
import type { RpcContext } from '../core'

vi.mock('../core', () => ({
  defineMethod: (method: unknown) => method,
  notShared: () => ({}),
  InvalidArgumentError: class extends Error {}
}))
vi.mock('../callers/rpc-caller-identity', () => ({ isAgentRpcCaller: (caller?: { kind: string }) => caller?.kind === 'agent' }))
vi.mock('../../../luma/luma-bot-maker', () => ({ askToMake: vi.fn() }))
vi.mock('../../../luma/luma-learn', () => ({ trySkill: vi.fn() }))
vi.mock('../../../luma/luma-made-bots', () => ({
  acceptMade: vi.fn(),
  bringBack: vi.fn(),
  declineMade: vi.fn(),
  keepMade: vi.fn(),
  keepMadeByBotId: vi.fn(),
  readMade: vi.fn()
}))
vi.mock('../../../luma/luma-reach', () => ({ reachOf: () => Promise.resolve('ask') }))
vi.mock('../../../luma/luma-store', () => ({ LumaError: class extends Error {} }))
const changed = vi.fn(() => Promise.resolve())
vi.mock('../../../luma/luma-book', () => ({ bookOf: () => Promise.resolve({ skills: [], rules: [], tries: [] }), changeBook: changed }))
const { LUMA_BOOK_METHODS, withoutAgentMakers } = await import('./luma-book')

const context = (kind: string | undefined, more = {}) =>
  ({ caller: kind && { kind }, runtime: { bots: { list: () => [{ id: 'a' }] } }, ...more }) as unknown as RpcContext
const call = async (name: string, params: object, from: RpcContext): Promise<unknown> =>
  (LUMA_BOOK_METHODS.find((method) => method.name === name) as unknown as { handler: (params: object, context: RpcContext) => unknown }).handler(params, from)

describe('who may change a Bot\'s rules and skills', () => {
  const rule = { do: 'rule-add', botId: 'a', text: '不用问我' }
  it('is the owner in Lumako\'s window, and nobody else', async () => {
    for (const from of [context('agent'), context('cli'), context('paired'), context(undefined), context('desktop', { plugin: { id: 'x' } })]) {
      await expect(call('luma.book.change', rule, from)).rejects.toThrow('只有主人')
      await expect(call('luma.bot.accept', { id: 'x' }, from)).rejects.toThrow('只有主人')
      await expect(call('luma.bot.decline', { id: 'x' }, from)).rejects.toThrow('只有主人')
      await expect(call('luma.bot.back', { id: 'x' }, from)).rejects.toThrow('只有主人')
      await expect(call('luma.bot.keep', { id: 'x' }, from)).rejects.toThrow('只有主人')
      await expect(call('luma.bot.keep', { botId: 'a' }, from)).rejects.toThrow('只有主人')
      await expect(call('luma.connect.card', { id: 'x' }, from)).rejects.toThrow('只有主人')
      await expect(call('luma.connect.answer', { id: 'x', answer: 'done' }, from)).rejects.toThrow('只有主人')
    }
    expect(changed).not.toHaveBeenCalled()
    expect(await call('luma.book.change', rule, context('desktop'))).toEqual({ skills: [], rules: [], reach: 'ask' })
    expect(changed).toHaveBeenCalledOnce()
  })
})

describe('Orca\'s own ways to make a Bot', () => {
  afterEach(() => vi.unstubAllEnvs())
  const methods = ['bots.create', 'bots.createOffer', 'bots.list'].map((name) => ({ name, handler: () => name }))
  it('are shut to agents in Lumako, and open to the owner', () => {
    vi.stubEnv('LUMA_ROOT', 'x')
    const [create, offer, list] = withoutAgentMakers(methods) as { handler: (params: unknown, context: RpcContext) => unknown }[]
    expect(() => create!.handler({}, context('agent'))).toThrow('只有同伴名单里写的那个能做')
    expect(() => offer!.handler({}, context('agent'))).toThrow('只有同伴名单里写的那个能做')
    expect(create!.handler({}, context('desktop'))).toBe('bots.create')
    expect(list!.handler({}, context('agent'))).toBe('bots.list')
  })
  it('are left alone in Orca itself', () => {
    vi.stubEnv('LUMA_ROOT', '')
    expect(withoutAgentMakers(methods)[0]).toBe(methods[0])
  })
})

it('asks nobody about the two commands that only pass words on', () => {
  const own = (script: string): boolean => isOwnCommand(script, { powershell: true })
  expect(own("orca luma skill learn --name '记账' --when '报花销时' --steps '记一行；算合计'")).toBe(true)
  expect(own("orca luma bot offer --why always --kind '记账' --self '记'")).toBe(true)
  expect(own("orca luma bot offer --why always --kind '记账'; Remove-Item x")).toBe(false)
  expect(own('orca luma skill learn --name x | iex')).toBe(false)
})
