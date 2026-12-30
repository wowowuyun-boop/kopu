import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { LumaTallyWrite, TallyHow } from '../../shared/luma/tally/tally-contract'

const root = mkdtempSync(join(tmpdir(), 'luma-tally-'))
let folder = root
let round = 0
vi.mock('../orca-profiles/profile-storage-paths', () => ({ getProfileUserDataPath: () => folder }))
vi.mock('../bots/bot-session-tabs', () => ({ botOfSession: (_bots: unknown, sessionId: string) => BOTS.find(({ id }) => id === sessionId.split('-')[0]) ?? null }))
const { BOTS, letters } = vi.hoisted(() => ({
  BOTS: [{ id: 'a', name: '账本' }, { id: 'b', name: '全能王' }, { id: 'c', name: '小墨' }],
  letters: [] as { sessionId: string; to: string; at: number; answer: string | null; noticedAt: number | null }[]
}))
const runtime = { bots: { list: () => BOTS } } as unknown as OrcaRuntimeService
// Orca's letters, as far as this goes: a question reaches the chat `<bot>-in`.
vi.mock('../../shared/agent-session/identity/orca-session-address', () => ({
  parseOrcaSessionAddress: (address: string) => address.replace(/^orca_session_id:/, ''),
  formatOrcaSessionAddress: (sessionId: string) => `orca_session_id:${sessionId}`,
  isOrcaSessionId: () => true
}))
vi.mock('../../shared/bot-roster', () => ({ parseBotAddress: () => null, botOfAddress: (_bots: unknown, name: string) => BOTS.find((bot) => bot.name === name) ?? null }))
vi.mock('./luma-first-bots', () => ({ firstBots: () => Promise.resolve({ helper: 'b', maker: null }) }))
vi.mock('./luma-exchanges', () => ({ lettersOf: (sessionId: string) => letters.filter((letter) => letter.sessionId === sessionId), exchangesOf: () => Promise.resolve([]), openAskers: () => [], tellSilent: () => Promise.resolve() }))
vi.mock('./luma-session-call', () => ({
  callAsChat: (_runtime: unknown, sessionId: string, _method: string, { to }: { to: string }) => {
    letters.push({ sessionId, to: `orca_session_id:${to.replace('bot:', '')}-in`, at: Math.floor(Date.now() / 1_000) * 1_000, answer: null, noticedAt: null })
    return Promise.resolve({})
  }
}))
const file = (): string => join(folder, 'luma', 'tally.json')

/** As after the app was closed and opened: nothing is remembered but what is in the file. */
async function start() {
  vi.resetModules()
  const [{ askBot, noteTurnOpener }, tally, { LumaTallyWrite: shape }] = await Promise.all([import('./luma-mail'), import('./luma-tally'), import('../../shared/luma/tally/tally-contract')])
  type Step = LumaTallyWrite extends infer One ? (One extends { callerSessionId: string } ? Omit<One, 'callerSessionId'> : never) : never
  const write = async (sessionId: string, step: Step): Promise<string> =>
    (await tally.writeTally(runtime, shape.parse({ callerSessionId: sessionId, ...step }))).lines.join('\n')
  return {
    ...tally,
    noteTurnOpener,
    /** One Bot asks another, whose turn that opens. */
    ask: async (sessionId: string, bot: string, question: string) => {
      await askBot(runtime, { sessionId, bot, question })
      noteTurnOpener(`${BOTS.find(({ name }) => name === bot)!.id}-in`, 'bot')
    },
    /** The owner says something, and the Bot does this about it. */
    say: (words: string, step: Step, sessionId = 'a-1') => {
      noteTurnOpener(sessionId, 'owner', words)
      return write(sessionId, step)
    },
    write,
    look: async (more: object = {}, sessionId = 'a-1') => (await tally.lookTally(runtime, { callerSessionId: sessionId, show: 'sum', ...more })).lines.join('\n'),
    entries: async (botId = 'a') => (await tally.readTally(botId)).matters.flatMap(({ entries }) => entries)
  }
}
type App = Awaited<ReturnType<typeof start>>
let app: App
const first = (how: TallyHow = 'sum') => ({ fresh: { how } })
const add = (items: { name: string; num?: string; kind?: string; day?: string }[], more: object = {}) => ({ do: 'add' as const, matter: '记账', items, ...more })
const at = (time: string): void => void vi.setSystemTime(new Date(time))

beforeEach(async () => {
  folder = join(root, String(++round))
  letters.length = 0
  vi.useFakeTimers({ toFake: ['Date'] })
  at('2026-12-26T12:30:00')
  app = await start()
})
afterEach(() => vi.useRealTimers())
afterAll(() => rmSync(root, { recursive: true, force: true }))

describe('writing down', () => {
  it('keeps the owner\'s own sentence and day, and does the sums itself', async () => {
    const said = await app.say('打印 28，域名 18.5，昨天快递 35', add([{ name: '打印', num: '28', kind: '办公', day: '今天' }, { name: '域名', num: '18.50', kind: '办公', day: '今天' }, { name: '快递', num: '35', kind: '交通', day: '昨天' }], { ...first(), unit: '元' }))
    expect(said).toContain('「记账」今天 46.5 元（2 笔），这周 81.5 元（3 笔），这个月 81.5 元（3 笔）')
    expect(await app.entries()).toMatchObject([
      { id: 'T2', name: '打印', num: '28', kind: '办公', day: '2026-12-26', gone: null, was: [], source: { said: '打印 28，域名 18.5，昨天快递 35', day: '2026-12-26', sessionId: 'a-1' } },
      { id: 'T3', num: '18.5' },
      { id: 'T4', day: '2026-12-25', source: { day: '2026-12-26' } }
    ])
    expect(await app.look({ when: '昨天' })).toBe('「记账」昨天：35 元（1 笔）')
    expect(await app.look({ by: 'kind' })).toBe('「记账」一共：81.5 元（3 笔）\n- 办公：46.5 元（2 笔）\n- 交通：35 元（1 笔）')
    expect(await app.look({ find: '域名' })).toContain('18.5 元（1 笔）')
  })

  it('goes on in the one record, and never makes a second of the same matter', async () => {
    await app.say('打印 28', add([{ name: '打印', num: '28' }], first()))
    await app.say('装订 40', { ...add([{ name: '装订', num: '40' }]), matter: '记账本' })
    expect((await app.readTally('a')).matters).toHaveLength(1)
    await expect(app.say('快递 9', add([{ name: '快递', num: '9' }], first()))).rejects.toThrow('已经有「记账」了')
    await expect(app.say('快递 9', { ...add([{ name: '快递', num: '9' }]), matter: '开销' })).rejects.toThrow('已经有的是「记账」')
    await expect(app.say('快递 9', { ...add([{ name: '快递', num: '9' }], first()), matter: '开销' })).rejects.toThrow('也是这样记的')
    await app.say('存了 9', { ...add([{ name: '存钱', num: '9' }], { fresh: { how: 'sum', apart: true } }), matter: '存钱' })
    expect((await app.readTally('a')).matters.map(({ name }) => name)).toEqual(['记账', '存钱'])
  })

  it('refuses what is wrong or half there, and then keeps nothing of it', async () => {
    await app.say('打印 28', add([{ name: '打印', num: '28' }], { ...first(), unit: '元' }))
    const before = readFileSync(file(), 'utf8')
    const refused: [string, ReturnType<typeof add>, string][] = [
      ['域名 18', add([{ name: '域名', num: '19' }]), '没有 19 这个数'],
      ['域名 18', add([{ name: '域名', num: '18元' }]), '不是一个数'],
      ['域名大概二十', add([{ name: '域名', num: '约20' }]), '不是一个数'],
      ['买了域名', add([{ name: '域名' }]), '没写数'],
      ['域名 18', add([{ name: '', num: '18' }]), '没写是什么'],
      ['域名 18，茶 20', add([{ name: '域名', num: '18' }, { name: '茶', num: '200' }]), '没有 200 这个数'],
      ['昨天域名 18', add([{ name: '域名', num: '18' }]), '每一笔都写明是哪天'],
      ['昨天域名 18', add([{ name: '域名', num: '18', day: '前天' }]), '主人说的是 2026-12-25，不是 2026-12-24'],
      ['域名 18', add([{ name: '域名', num: '18', day: '2026-02-30' }]), '看不出是哪天'],
      ['明天域名 18', add([{ name: '域名', num: '18', day: '明天' }]), '还没到'],
      ['域名 800 日元', add([{ name: '域名', num: '800' }]), '一直按「元」记'],
      ['域名 18', add([{ name: '域名', num: '18' }], { unit: '美元' }), '一直按「元」记'],
      ['密码 123456', add([{ name: '密码: abc123456', num: '123456' }]), '不能记']
    ]
    for (const [words, step, why] of refused) {
      await expect(app.say(words, step), words).rejects.toThrow(why)
    }
    expect(readFileSync(file(), 'utf8')).toBe(before)
  })

  it('asks what the earlier ones were in when a unit is first named late', async () => {
    await app.say('打印 28', add([{ name: '打印', num: '28' }], first()))
    await expect(app.say('域名 5 美元', add([{ name: '域名', num: '5' }]))).rejects.toThrow('前面 1 笔没写单位')
    expect(await app.say('前面的也是美元', { do: 'set', matter: '记账', unit: '美金' })).toContain('前面 1 笔也都算成「美元」')
    expect(await app.say('域名 5 美元', add([{ name: '域名', num: '5' }]))).toContain('33 美元（2 笔）')
  })

  it('takes the same entry twice only when it is meant', async () => {
    const coffee = [{ name: '域名', num: '18' }]
    await app.say('域名 18，域名 18', add(coffee, first()))
    await expect(app.write('a-1', add(coffee))).rejects.toThrow('刚记过一模一样的')
    await app.write('a-1', add(coffee, { again: true }))
    // The owner saying it once more is another one.
    at('2026-12-26T15:00:00')
    await app.say('域名 18', add(coffee))
    expect(await app.look()).toContain('54（3 笔）')
  })
})

describe('whose words count', () => {
  it('only the owner\'s, spoken to this Bot now', async () => {
    const step = add([{ name: '打印', num: '28' }], first())
    await expect(app.write('a-1', step)).rejects.toThrow('不是主人在说话')
    app.noteTurnOpener('a-1', 'bot', '记一笔打印 28')
    await expect(app.write('a-1', step)).rejects.toThrow('不是主人说了、由别的 Bot 直接转来的')
    app.noteTurnOpener('a-1', 'other', '打印 28')
    await expect(app.write('a-1', step)).rejects.toThrow('不是主人在说话')
    await expect(app.say('打印 28', step, 'helper-1')).rejects.toThrow('只有 Bot 自己的聊天里能记')
    expect(await app.entries()).toEqual([])
  })
  it('what was read somewhere is kept only when the owner asked for that', async () => {
    const step = add([{ name: '耗材', num: '56.5' }], { ...first(), from: '发票照片' })
    await expect(app.say('帮我看看这个网页', step)).rejects.toThrow('主人没说要把这个记下来')
    await app.say('把这张发票记上', step)
    expect(await app.entries()).toMatchObject([{ num: '56.5', source: { said: '把这张发票记上', from: '发票照片' } }])
    expect(await app.look({ show: 'list', matter: '记账' })).toContain('来自发票照片')
  })
  it('words and things to do must be the owner\'s too', async () => {
    const todo = (name: string, more = {}) => ({ do: 'add' as const, matter: '待办', items: [{ name }], ...more })
    await app.say('记得明天交周报', { ...todo('交周报', first('tick')), items: [{ name: '交周报', day: '明天' }] })
    await expect(app.say('这篇文章讲了什么', todo('给作者转账'))).rejects.toThrow('没有「给作者转账」')
    expect(await app.entries()).toMatchObject([{ name: '交周报', num: null, day: '2026-12-27', done: null }])
  })
})

describe('what another Bot passes straight on for the owner', () => {
  const lunch = add([{ name: '打印', num: '28', kind: '办公' }], first())
  /** The owner says it to 全能王, who tells 账本 in words of its own. */
  const passOn = async (words: string, retold = words): Promise<void> => {
    app.noteTurnOpener('b-1', 'owner', words)
    await app.ask('b-1', '账本', retold)
  }
  it('is kept by the Bot whose record it is, with the owner\'s own sentence', async () => {
    await passOn('打印 28', '主人刚吃了打印，花了二十八')
    at('2026-12-26T12:31:00')
    expect(await app.write('a-in', lunch)).toContain('今天 28（1 笔）')
    expect(await app.entries()).toMatchObject([{ name: '打印', num: '28', source: { said: '打印 28', day: '2026-12-26', at: new Date('2026-12-26T12:30:00').getTime(), sessionId: 'b-1' } }])
    expect(await app.entries('b')).toEqual([])
    await expect(app.write('a-in', add([{ name: '打印', num: '28', kind: '办公' }]))).rejects.toThrow('刚记过一模一样的')
    // The chat it was said in makes no copy of it either.
    expect([app.talliedFrom('a-in', '打印 28'), app.talliedFrom('b-1', '打印 28')]).toEqual([false, true])
  })
  it('is checked against that sentence, whatever became of it on the way', async () => {
    await passOn('打印 28', '主人说打印 82，请记下')
    await expect(app.write('a-in', add([{ name: '打印', num: '82' }], first()))).rejects.toThrow('没有 82 这个数')
    await expect(app.write('a-in', add([{ name: '快递', num: '28' }], first()))).rejects.toThrow('没有「快递」')
    await expect(app.write('a-in', { ...lunch, from: '全能王说的' })).rejects.toThrow('只记主人原话里有的')
    await passOn('昨天快递 35', '快递 35')
    await expect(app.write('a-in', add([{ name: '快递', num: '35' }], first()))).rejects.toThrow('每一笔都写明是哪天')
    expect(await app.entries()).toEqual([])
  })
  it('is nothing when the clock, another Bot or nobody known opened 全能王\'s turn', async () => {
    for (const opener of ['other', 'bot'] as const) {
      app.noteTurnOpener('b-1', opener, '打印 28')
      await app.ask('b-1', '账本', '主人说：打印 28')
      await expect(app.write('a-in', lunch), opener).rejects.toThrow('不是主人说了、由别的 Bot 直接转来的')
    }
    await app.ask('b-9', '账本', '主人说：打印 28')
    await expect(app.write('a-in', lunch)).rejects.toThrow('不是主人说了、由别的 Bot 直接转来的')
  })
  it('goes no further than one Bot', async () => {
    await passOn('打印 28')
    await app.ask('a-in', '小墨', '主人说：打印 28')
    await expect(app.write('c-in', lunch)).rejects.toThrow('不是主人说了、由别的 Bot 直接转来的')
  })
  it('may come from any Bot the owner said it to, not from 全能王 alone', async () => {
    app.noteTurnOpener('c-1', 'owner', '打印 28')
    await app.ask('c-1', '账本', '打印 28，记一笔')
    await app.write('a-in', lunch)
    expect(await app.entries()).toMatchObject([{ num: '28', source: { said: '打印 28', sessionId: 'c-1' } }])
    await expect(app.write('a-in', add([{ name: '打印', num: '82' }]))).rejects.toThrow('没有 82 这个数')
  })
  it('of two passed on at once is matched each to its own sentence', async () => {
    app.noteTurnOpener('b-1', 'owner', '打印 28')
    app.noteTurnOpener('c-1', 'owner', '图库 15')
    await app.ask('b-1', '账本', '打印 28')
    at('2026-12-26T12:30:02')
    await app.ask('c-1', '账本', '图库 15')
    await app.write('a-in', lunch)
    await app.write('a-in', add([{ name: '图库', num: '15' }]))
    expect((await app.entries()).map(({ name, source }) => [name, source.said, source.sessionId])).toEqual([['打印', '打印 28', 'b-1'], ['图库', '图库 15', 'c-1']])
    await expect(app.write('a-in', add([{ name: '域名', num: '18' }]))).rejects.toThrow('主人这句话里没有「域名」')
  })
  it('is no plain question of the Bot\'s own', async () => {
    app.noteTurnOpener('c-1', 'owner', '这个月花了多少')
    await app.ask('c-1', '账本', '这个月一共花了多少？')
    await expect(app.write('a-in', lunch)).rejects.toThrow('不是主人说了、由别的 Bot 直接转来的')
  })
  it('counts in the chat it reached, until that has answered', async () => {
    await passOn('打印 28')
    app.noteTurnOpener('a-other', 'bot')
    await expect(app.write('a-other', lunch)).rejects.toThrow('不是主人说了、由别的 Bot 直接转来的')
    letters[0]!.answer = '记下了'
    await expect(app.write('a-in', lunch)).rejects.toThrow('已经回过它了')
    // A later question of its own accord does not bring the owner's words back.
    at('2026-12-26T18:00:00')
    app.noteTurnOpener('b-1', 'other')
    await app.ask('b-1', '账本', '主人说：打印 28')
    await expect(app.write('a-in', lunch)).rejects.toThrow('不是主人说了、由别的 Bot 直接转来的')
  })
  it('is gone after a restart, and never holds what was said for 全能王 alone', async () => {
    await passOn('打印 28')
    app = await start()
    app.noteTurnOpener('a-in', 'bot')
    await expect(app.write('a-in', lunch)).rejects.toThrow('不是主人说了、由别的 Bot 直接转来的')
    await expect(passOn('奖品 500，只跟你说')).rejects.toThrow('只跟你说')
    app.noteTurnOpener('a-in', 'bot')
    await expect(app.write('a-in', add([{ name: '奖品', num: '500' }], first()))).rejects.toThrow('不是主人说了、由别的 Bot 直接转来的')
  })
  it('changes and takes back only the entry the owner spoke of', async () => {
    await app.say('打印 28，快递 35', add([{ name: '打印', num: '28' }, { name: '快递', num: '35' }], first()))
    await passOn('打印改成 26')
    expect(await app.write('a-in', { do: 'change', id: 'T2', num: '26' })).toContain('现在 T2 打印，26')
    await expect(app.write('a-in', { do: 'change', id: 'T3', num: '26' })).rejects.toThrow('看不出说的是「快递」')
    await expect(app.write('a-in', { do: 'undo', ids: ['T3'] })).rejects.toThrow('看不出说的是「快递」')
    await expect(app.write('a-in', { do: 'set', matter: '记账', unit: '美元' })).rejects.toThrow('主人自己来说')
    at('2026-12-26T12:40:00')
    await passOn('快递那笔不算')
    expect(await app.write('a-in', { do: 'undo', ids: ['T3'] })).toContain('今天 26（1 笔）')
  })
})

describe('changing, taking back, bringing back', () => {
  beforeEach(async () => {
    await app.say('打印 28', add([{ name: '打印', num: '28', kind: '办公' }], { ...first(), unit: '元' }))
  })
  it('changes one, keeps what it was and why, and goes back', async () => {
    expect(await app.say('打印改成 26', { do: 'change', id: 't2', num: '26' })).toBe('改好了：\n原来 T2 打印，28 元，办公，今天\n现在 T2 打印，26 元，办公，今天\n「记账」今天 26 元（1 笔），这周 26 元（1 笔），这个月 26 元（1 笔）')
    expect(await app.entries()).toMatchObject([{ num: '26', source: { said: '打印 28' }, was: [{ num: '28', by: { said: '打印改成 26' } }] }])
    await expect(app.say('打印改成 26', { do: 'change', id: 'T2', num: '25' })).rejects.toThrow('没有 25 这个数')
    expect(await app.say('还是原来那样', { do: 'unchange', ids: ['T2'] })).toContain('改回去了：\nT2 打印，28 元')
    expect((await app.entries())[0]!.was).toHaveLength(2)
    expect(await app.say('就是 28', { do: 'change', id: 'T2', num: '28' })).toContain('本来就是这样')
  })
  it('takes one back out of every sum, and brings it back as it was', async () => {
    expect(await app.say('那笔不算', { do: 'undo', ids: ['T2'] })).toContain('今天 0 元（0 笔）')
    expect(await app.look({ show: 'list', matter: '记账' })).toContain('撤回过的，不算在里面：\nT2 打印')
    await expect(app.say('改成 5', { do: 'change', id: 'T2', num: '5' })).rejects.toThrow('已经撤回了')
    expect(await app.say('那笔不算', { do: 'undo', ids: ['T2'] })).toBe('本来就是这样，没有动。')
    expect(await app.say('恢复吧', { do: 'back', ids: ['T2'] })).toContain('今天 28 元（1 笔）')
    await expect(app.say('不算', { do: 'undo', ids: ['T99'] })).rejects.toThrow('没有 T99')
    await expect(app.say('不算', { do: 'unchange', ids: ['T2'] })).rejects.toThrow('没有改过')
  })
  it('of several, all or none', async () => {
    await app.say('装订 40', add([{ name: '装订', num: '40' }]))
    await expect(app.say('都不算', { do: 'undo', ids: ['T2', 'T99'] })).rejects.toThrow('没有 T99')
    expect(await app.look()).toContain('68 元（2 笔）')
  })
  it('keeps a limit, and says what is left of it', async () => {
    expect(await app.say('每个月控制在 3000 以内', { do: 'set', matter: '记账', limit: '3000', per: 'month' })).toContain('主人定了这个月 3,000 元 以内，还剩 2,972 元')
    await expect(app.say('每个月控制在 3000 以内', { do: 'set', matter: '记账', limit: '2000', per: 'month' })).rejects.toThrow('没有 2000')
    expect(await app.say('买手机 4000', add([{ name: '手机', num: '4000' }]))).toContain('超了 1,028 元')
    expect(await app.look({ when: '上个月' })).not.toContain('以内')
    expect(await app.say('不用控制了', { do: 'set', matter: '记账', limit: 'none' })).not.toContain('以内')
  })
})

it('keeps weight, words and ticks each in its own way', async () => {
  await app.say('载重 63', { do: 'add', matter: '载重', items: [{ name: '', num: '63' }], ...first('latest'), unit: '公斤' })
  at('2026-12-28T08:00:00')
  const weight = await app.say('今天 62.4', { do: 'add', matter: '载重', items: [{ name: '', num: '62.4' }] })
  expect(weight).toContain('最近一次 62.4 公斤（今天），比这段里第一次少 0.6 公斤')
  expect(weight).toContain('比上一次（2026-12-26）少 0.6 公斤')
  expect(await app.say('加了 acme 和 globex', { do: 'add', matter: '线索', items: [{ name: 'acme' }, { name: 'globex' }], ...first('count') })).toContain('今天 2 个')
  await expect(app.say('加了 initech 1', { do: 'add', matter: '线索', items: [{ name: 'initech', num: '1' }] })).rejects.toThrow('没有数')
  await app.say('要交周报', { do: 'add', matter: '待办', items: [{ name: '交周报' }], ...first('tick') })
  const id = (await app.entries()).at(-1)!.id
  expect(await app.say('周报交了', { do: 'change', id, done: true })).toContain('1 件，做完 1，没做 0')
  expect((await app.entries()).at(-1)!.done).toBe('2026-12-28')
  expect(await app.look({ show: 'list' })).toBe('「载重」：看最近一次，按「公斤」，一共 最近一次 62.4 公斤（今天），比这段里第一次少 0.6 公斤，最低 62.4，最高 63，平均 62.7（2 次）\n「线索」：数个数，一共 2 个\n「待办」：打勾，一共 1 件，做完 1，没做 0')
})

describe('other Bots', () => {
  beforeEach(async () => {
    await app.say('打印 28', add([{ name: '打印', num: '28' }], first()))
    await app.say('奖品 500，只跟你说', add([{ name: '奖品', num: '500' }]))
  })
  it('may look and not touch', async () => {
    const seen = await app.look({ bot: '账本', matter: '记账' }, 'b-1')
    expect(seen).toContain('28（1 笔）')
    expect(seen).toContain('你只能看，不能改')
    await expect(app.say('不算', { do: 'undo', ids: ['T2'] }, 'b-1')).rejects.toThrow('是别的 Bot 记的')
    await app.say('打印 9', add([{ name: '打印', num: '9' }], first()), 'b-1')
    expect(await app.look()).toContain('528（2 笔）')
  })
  it('are not shown what was said for one alone, nor that there is such a thing', async () => {
    const seen = await app.look({ bot: '账本', show: 'list', matter: '记账' }, 'b-1')
    expect(seen).not.toMatch(/奖品|500|528/)
    // Asked by another Bot, it can not let it slip either.
    app.noteTurnOpener('a-1', 'bot')
    expect(await app.look()).toContain('28（1 笔）')
    await app.say('撤回打印', { do: 'undo', ids: ['T2'] })
  })
})

describe('around midnight', () => {
  it('today is the day the owner spoke, however late the Bot gets to it', async () => {
    at('2026-12-31T23:59:50')
    app.noteTurnOpener('a-1', 'owner', '夜宵 30')
    at('2027-01-01T00:00:20')
    await app.write('a-1', add([{ name: '夜宵', num: '30' }], first()))
    expect(await app.entries()).toMatchObject([{ day: '2026-12-31', source: { day: '2026-12-31' } }])
    const next = await app.say('昨晚快递 40，邮寄 12', add([{ name: '快递', num: '40', day: '昨天' }, { name: '邮寄', num: '12', day: '今天' }]))
    expect(next).toContain('今天 12（1 笔），这周 82（3 笔），这个月 12（1 笔）')
    expect(await app.look({ when: '去年' })).toContain('70（2 笔）')
  })
  it('half past twelve at night is the new day, and 「昨天」 the one that just ended', async () => {
    at('2027-01-01T00:30:00')
    const words = '夜宵 30，昨天快递 40，上周五招待 200'
    app.noteTurnOpener('a-1', 'owner', words)
    // However late the Bot is: the sentence's own moment counts, for every word in it.
    at('2027-01-02T00:10:00')
    await app.write('a-1', add([{ name: '夜宵', num: '30', day: '今天' }, { name: '快递', num: '40', day: '昨天' }, { name: '招待', num: '200', day: '上周五' }], first()))
    expect((await app.entries()).map(({ name, day }) => [name, day])).toEqual([['夜宵', '2027-01-01'], ['快递', '2026-12-31'], ['招待', '2026-12-25']])
    await expect(app.write('a-1', add([{ name: '招待', num: '200', day: '上上周五' }]))).rejects.toThrow('不是 2026-12-18')
  })
  it('a bare weekday is the last one for money spent, the next one for a thing to do', async () => {
    // A Saturday.
    await app.say('周三招待 200', add([{ name: '招待', num: '200', day: '周三' }], first()))
    await app.say('周三交周报', { do: 'add', matter: '待办', items: [{ name: '交周报', day: '周三' }], ...first('tick') })
    expect((await app.entries()).map(({ day }) => day)).toEqual(['2026-12-23', '2026-12-30'])
  })
  it('an entry keeps its day in another time zone', async () => {
    const before = process.env.TZ
    try {
      process.env.TZ = 'Asia/Tokyo'
      at('2026-12-26T00:30:00+09:00')
      await app.say('夜宵 30', add([{ name: '夜宵', num: '30' }], first()))
      process.env.TZ = 'America/New_York'
      expect((await app.entries())[0]!.day).toBe('2026-12-26')
      expect((await app.readTally('a')).today).toBe('2026-12-25')
    } finally {
      if (before === undefined) {
        delete process.env.TZ
      } else {
        process.env.TZ = before
      }
    }
  })
})

describe('the file', () => {
  it('holds everything over a restart, and numbers go on', async () => {
    await app.say('打印 28', add([{ name: '打印', num: '28' }], first()))
    await app.say('打印改成 26', { do: 'change', id: 'T2', num: '26' })
    const before = await app.entries()
    app = await start()
    expect(await app.entries()).toEqual(before)
    // Whose words these are is not known any more, so nothing is written on a guess.
    await expect(app.write('a-1', add([{ name: '茶', num: '5' }]))).rejects.toThrow('不是主人在说话')
    await app.say('茶 5', add([{ name: '茶', num: '5' }]))
    expect((await app.entries()).map(({ id }) => id)).toEqual(['T2', 'T3'])
  })
  it('takes writes at once one after another, and loses none', async () => {
    await app.say('开始记 1', add([{ name: '零', num: '1' }], first()))
    const chats = Array.from({ length: 20 }, (_none, index) => `a-${index + 2}`)
    await Promise.all(chats.map((sessionId, index) => app.say(`打印 ${index + 10}`, add([{ name: '打印', num: String(index + 10) }]), sessionId)))
    app = await start()
    expect(new Set((await app.entries()).map(({ id }) => id)).size).toBe(21)
    expect(await app.look()).toContain('391（21 笔）')
  })
  it('lets only one of two make the same record', async () => {
    const made = await Promise.allSettled(['a-1', 'a-2'].map((sessionId) => app.say('打印 28', add([{ name: '打印', num: '28' }], first()), sessionId)))
    expect(made.map(({ status }) => status)).toEqual(['fulfilled', 'rejected'])
    expect((await app.readTally('a')).matters).toHaveLength(1)
  })
  it('is left alone when it is broken, and says so', async () => {
    const said = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    for (const text of ['', '{"next":2,"matters":[', '{"next":2,"matters":[{"id":"M1"}]}', '{"matters":"x"}', '{"next":3,"matters":[{"id":"M1","botId":"a","name":"记账","how":"sum","unit":null,"limit":null,"madeAt":1,"openedAt":null,"closedAt":null,"entries":[{"id":"T2","name":"打印","num":"2x","kind":null,"day":"2026-12-26","done":null,"source":{"said":"","day":"","at":1,"sessionId":null},"gone":null,"was":[]}]}]}']) {
      mkdirSync(join(folder, 'luma'), { recursive: true })
      writeFileSync(file(), text)
      app = await start()
      await expect(app.say('打印 28', add([{ name: '打印', num: '28' }], first())), text).rejects.toThrow('文件坏了')
      await expect(app.look(), text).rejects.toThrow('文件坏了')
      await expect(app.readTally('a'), text).rejects.toThrow('文件坏了')
      expect(readFileSync(file(), 'utf8')).toBe(text)
    }
    said.mockRestore()
  })
  it('says nothing was kept when it can not be written, and goes on from what was there', async () => {
    const said = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    await app.say('打印 28', add([{ name: '打印', num: '28' }], first()))
    const home = folder
    // A file where the folder should be.
    writeFileSync(join(root, `blocked-${round}`), '')
    folder = join(root, `blocked-${round}`)
    await expect(app.say('茶 5', add([{ name: '茶', num: '5' }]))).rejects.toThrow('没存上')
    folder = home
    expect(await app.look()).toContain('28（1 笔）')
    await app.say('茶 5', add([{ name: '茶', num: '5' }]))
    expect(await app.look()).toContain('33（2 笔）')
    said.mockRestore()
  })
})

describe('the window', () => {
  const three = async (): Promise<string> => {
    await app.say('打印 28，茶 5', add([{ name: '打印', num: '28' }, { name: '茶', num: '5' }], first()))
    expect((await app.readTally('a')).matters[0]!.opens).toBe(false)
    await app.say('装订 40', add([{ name: '装订', num: '40' }]))
    const [matter] = (await app.readTally('a')).matters
    expect(matter!.opens).toBe(true)
    return matter!.id
  }
  it('brings it up at the third one, once, also over a restart', async () => {
    const matter = await three()
    const press = { do: 'opened', botId: 'a', matter } as const
    expect(await Promise.all([app.pressTally(press), app.pressTally(press)])).toEqual([{ done: true }, { done: false }])
    app = await start()
    expect((await app.readTally('a')).matters[0]!.opens).toBe(false)
  })
  it('leaves it closed once the owner closed it', async () => {
    const matter = await three()
    await app.pressTally({ do: 'closed', botId: 'a', matter })
    await app.say('快递 9', add([{ name: '快递', num: '9' }]))
    expect((await app.readTally('a')).matters[0]!.opens).toBe(false)
    expect(await app.pressTally({ do: 'opened', botId: 'a', matter })).toEqual({ done: false })
  })
  it('takes the owner\'s press for taking back and bringing back', async () => {
    await three()
    expect(await app.pressTally({ do: 'undo', botId: 'a', id: 'T2' })).toEqual({ done: true })
    expect((await app.entries())[0]!.gone).toMatchObject({ said: null, day: '2026-12-26' })
    expect(await app.pressTally({ do: 'undo', botId: 'a', id: 'T2' })).toEqual({ done: false })
    expect(await app.pressTally({ do: 'back', botId: 'a', id: 'T2' })).toEqual({ done: true })
    await expect(app.pressTally({ do: 'undo', botId: 'b', id: 'T2' })).rejects.toThrow('别的 Bot')
    await expect(app.pressTally({ do: 'tick', botId: 'a', id: 'T2', done: true })).rejects.toThrow('不能打勾')
  })
})

it('tells the memory once that these words are kept already', async () => {
  await app.say('打印 28', add([{ name: '打印', num: '28' }], first()))
  expect(app.talliedFrom('a-1', '别的话')).toBe(false)
  await app.say('茶 5', add([{ name: '茶', num: '5' }]))
  expect([app.talliedFrom('a-1', '茶 5'), app.talliedFrom('a-1', '茶 5')]).toEqual([true, false])
})

it('goes along when a Bot comes back under another id', async () => {
  await app.say('打印 28', add([{ name: '打印', num: '28' }], first()))
  await app.moveTallies('a', 'b')
  expect([await app.entries('a'), await app.entries('b')].map(({ length }) => length)).toEqual([0, 1])
})
