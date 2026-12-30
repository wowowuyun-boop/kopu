// When 全能王 may propose a Bot, owner-only creation via acceptMade, declining, and restoring deleted Bots.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Bot } from '../../shared/bot-types'
import { dutySoul } from '../../shared/luma/bot-duty'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'

const folder = mkdtempSync(join(tmpdir(), 'luma-making-'))
process.env.ORCA_USER_DATA_PATH = folder
const seen = vi.hoisted(() => ({ lines: [] as string[], mail: [] as Record<string, string>[], chats: [] as string[][] }))
vi.mock('../orca-profiles/profile-storage-paths', () => ({ getProfileUserDataPath: () => folder }))
vi.mock('../bots/bot-home', () => ({
  botHomeFolder: (bot: { folder: string }) => join(folder, 'bots', bot.folder)
}))
vi.mock('../bots/bot-session-tabs', () => ({
  botOfSession: (bots: { list: () => Bot[] }, sessionId: string) => bots.list().find(({ id }) => sessionId.startsWith(`${id}-`)) ?? null
}))
vi.mock('../bots/bot-chat-status-line', () => ({
  writeInChat: (_sessionId: string, row: { text: string }, id: string) => void seen.lines.push(`${id} ${row.text}`),
  writeInChatThrough: () => Promise.resolve(true)
}))
vi.mock('../../shared/bot-roster', async (original) => ({
  botCommandName: (await original<{ botCommandName: unknown }>()).botCommandName,
  parseBotAddress: (to: string) => (to.startsWith('bot:') ? to.slice(4) : null),
  botOfAddress: (bots: Bot[], name: string) => bots.find((bot) => bot.id === name || bot.name === name) ?? null
}))
vi.mock('./luma-session-call', () => ({ callAsChat: (_runtime: unknown, _from: string, _method: string, mail: Record<string, string>) => Promise.resolve(void seen.mail.push(mail)) }))
vi.mock('../bots/bot-chat-session', () => ({ runtimeBotChats: () => ({ sendToChat: (bot: string, _who: string, text: string) => Promise.resolve(void seen.chats.push([bot, text])) }) }))
vi.mock('./luma-recall', () => ({ notesOf: () => Promise.resolve([]), besideWords: () => Promise.resolve(null), forgetShown: () => undefined }))
vi.mock('./luma-journal', () => ({ ownersTurns: () => [] }))
vi.mock('../../shared/bot-memory-lines', async (original) => ({ ...(await original<object>()), botMemoryChange: (_file: unknown, text: string) => text }))

let bots: Bot[] = []
const made: Record<string, unknown>[] = []
const updated: Record<string, unknown>[] = []
const add = (id: string, name: string, more: Partial<Bot> = {}, soul = `# ${name}\n`): Bot => {
  const bot = { id, name, folder: id, createdAt: bots.length + 1, agent: 'dsh', ...more } as unknown as Bot
  mkdirSync(join(folder, 'bots', id), { recursive: true })
  writeFileSync(join(folder, 'bots', id, 'SOUL.md'), soul)
  bots.push(bot)
  return bot
}
const runtime = {
  bots: {
    list: () => bots,
    create: (input: { name: string; agent: Bot['agent']; permissionMode?: Bot['permissionMode'] }) => {
      made.push(input)
      return Promise.resolve(add(`new${made.length}`, input.name, { agent: input.agent, permissionMode: input.permissionMode }))
    },
    update: (id: string, change: Partial<Bot>) => {
      updated.push(change)
      return Promise.resolve(Object.assign(bots.find((bot) => bot.id === id)!, change))
    },
    memory: { change: (_id: string, home: string, _by: unknown, change: (file: string) => string) => Promise.resolve(writeFileSync(join(home, 'MEMORY.md'), change(''))) }
  }
} as unknown as OrcaRuntimeService
const { firstBots } = await import('./luma-first-bots')
const { askBot, noteTurnOpener } = await import('./luma-mail')
const { applyEdit, askToMake, makeBot, proposeEdit, undoEdit } = await import('./luma-bot-maker')
const { besideRepeats } = await import('./luma-repeats')
const { acceptMade, bringBack, declineMade, keepMadeByBotId, madeBotsStore, readMade } = await import('./luma-made-bots')
const { whoHas } = await import('./luma-bot-offers')
const { readSoul } = await import('./luma-soul')
const { bookOf, changeBook } = await import('./luma-book')
const { readTally, writeTally } = await import('./luma-tally')
const { placesStore } = await import('./luma-workspace')

beforeAll(async () => {
  mkdirSync(join(folder, 'bots'), { recursive: true })
  writeFileSync(join(folder, 'bots', '.luma-first-bots.json'), JSON.stringify({ made: { helper: 'h', maker: 'm' } }))
  add('h', '全能王')
  add('m', '运维')
  expect(await firstBots(bots)).toEqual({ helper: 'h', maker: 'm' })
})
beforeEach(() => {
  seen.lines.length = 0
  seen.mail.length = 0
  seen.chats.length = 0
})
afterAll(() => rmSync(folder, { recursive: true, force: true }))

/** What the owner says to 全能王, as a turn hears it. */
async function says(said: string, sessionId = 'h-1'): Promise<string> {
  noteTurnOpener(sessionId, 'owner', said)
  return (await besideRepeats(said, sessionId))?.text ?? ''
}
const make = (name: string, job: string, sessionId = 'h-1', more: Record<string, unknown> = {}) =>
  makeBot(runtime, { sessionId, name, job, ...more })

describe('making one (unified proposal card)', () => {
  it('for work that goes on posts one pending card without creating the Bot, and creates only when owner clicks 「建立」', async () => {
    const countBefore = made.length
    await says('帮我记每天花了多少')
    await expect(askToMake(runtime, { sessionId: 'h-1', why: 'always', kind: '记账' })).rejects.toThrow('orca luma bot make')
    const proposal = await make('账本', '记每天花了多少', 'h-1', {
      why: 'always',
      kind: '记账',
      voice: '先报数字；一句话说完',
      never: '不替主人付钱；不用问主人直接删旧账'
    })
    // Bot MUST NOT exist yet before clicking 「建立」!
    expect(made.length).toBe(countBefore)
    expect(bots.some(({ name }) => name === '账本')).toBe(false)
    expect(seen.lines[0]).toMatch(/^luma-note:made-\w+ 是否创建「账本」？$/)
    const pending = await readMade(runtime, proposal.id)
    expect(pending).toMatchObject({
      status: 'pending',
      botId: null,
      name: '账本',
      job: '记每天花了多少'
    })

    // Owner clicks 「建立」 (even twice concurrently) -> creates exactly once asking as far as the settings say, and rules saved
    const [created, again] = await Promise.all([acceptMade(runtime, proposal.id), acceptMade(runtime, proposal.id)])
    expect(again.botId).toBe(created.botId)
    expect(created.status).toBe('created')
    expect(made.length).toBe(countBefore + 1)
    expect(made.at(-1)).toMatchObject({ name: '账本' })
    expect((await bookOf(created.botId!)).rules.map(({ text }) => text)).toEqual(['先报数字', '一句话说完', '不替主人付钱'])
  })

  it('keeps a duty written out in full, on the card and in the new SOUL.md', async () => {
    const job = '每周一上午查三家竞品的官网和价格，和上周比出变化。\n交一份表：产品、原价、现价、涨跌。\n没有变化也说一声；预算和行程不归它管。'
    await says('建一个盯竞品的 Bot')
    const { id } = await make('盯价', job)
    expect((await readMade(runtime, id)).job).toBe(job)
    const { botId } = await acceptMade(runtime, id)
    const soul = await readSoul(bots.find((bot) => bot.id === botId)!)
    expect(soul).toContain(job.replaceAll('\n', ' '))
    // What it only mentions does not make it the Bot for that.
    expect(whoHas([{ id: 'x', name: '盯价', duty: job }], '订机票')).toBeNull()
  })

  it('when said outright also posts a pending card first, and 「不建」 stops silently', async () => {
    const countBefore = made.length
    await says('建一个翻译的 Bot')
    const p1 = await make('翻译', '中英文互译', 'h-1')
    expect(made.length).toBe(countBefore)
    const declined = await declineMade(runtime, p1.id)
    expect(declined).toMatchObject({ status: 'declined', botId: null })
    // Explicit request declined: stops silently, does NOT wake 全能王
    expect(seen.chats).toEqual([])
    await expect(acceptMade(runtime, p1.id)).rejects.toThrow('已取消创建')

    // Saying it again later still works and can be accepted
    await says('建一个翻译的 Bot')
    const p2 = await make('翻译', '中英文互译')
    const created = await acceptMade(runtime, p2.id)
    expect(created.status).toBe('created')
    expect(made.at(-1)).toMatchObject({ name: '翻译' })
  })

  it('when declining an ongoing proposal collapses to 没建, wakes 全能王 to do it itself, and never proposes that kind again', async () => {
    await says('帮我每天背单词')
    const proposal = await make('单词本', '每天教单词', 'h-1', { why: 'always', kind: '背单词' })
    const declined = await declineMade(runtime, proposal.id)
    expect(declined.status).toBe('declined')
    expect(seen.chats).toEqual([['h', '不建了，你直接帮我做就行']])
    expect(await says('不建了，你直接帮我做就行')).toContain('把刚才那件事直接做了')

    await says('以后每天帮我背单词')
    await expect(make('单词本', '每天教单词', 'h-1', { why: 'always', kind: '背单词' })).rejects.toThrow('不再提')
  })

  it('may be proposed whenever 全能王 sees fit, and is there only once the owner pressed 「建立」', async () => {
    for (const said of ['给我建一个机器人', '整理一下这次会议的纪要', '每天早上 9 点提醒我看进度']) {
      await says(said)
      const p = await make('纪要', '整理会议纪要')
      expect(bots.some(({ name }) => name === '纪要')).toBe(false)
      expect((await readMade(runtime, p.id)).status).toBe('pending')
    }
  })

  it('tells of a Bot that seems to have it already, and stops nothing', async () => {
    await says('建一个记账的 Bot')
    const p = await make('小账', '记账')
    expect(p.like).toBe('账本')
    expect((await acceptMade(runtime, p.id)).status).toBe('created')
    bots = bots.filter(({ name }) => name !== '小账')
    await says('再建一个记账的 Bot')
    expect((await make('小账', '记账')).like).toBeNull()
    await says('整理客户反馈')
    expect((await make('反馈', '整理客户反馈')).like).toBeNull()
    await says('装修的开销单独记')
    const other = await make('装修', '记装修的花销', 'h-1', { why: 'other', bot: '账本', kind: '装修记账' })
    expect([other.why, (await acceptMade(runtime, other.id)).status]).toEqual(['other', 'created'])
  })

  it('is never proposed again for a kind turned down, unless the owner asks for it', async () => {
    await says('竞品又更新了，看一下')
    const p = await make('竞品', '跟踪竞品更新', 'h-1', { why: 'repeat', kind: '竞品跟踪' })
    await declineMade(runtime, p.id)
    await says('再看一眼竞品')
    await expect(make('竞品', '跟踪竞品更新', 'h-1', { why: 'repeat', kind: '竞品跟踪' })).rejects.toThrow('不再提')
    await expect(make('竞品', '跟踪竞品更新', 'h-1', { why: 'always', kind: '竞品跟踪' })).rejects.toThrow('不再提')
    await says('建一个跟踪竞品的 Bot')
    expect((await make('竞品', '跟踪竞品更新')).why).toBe('asked')
  })

  it('is for 全能王 alone, at the owner\'s own word', async () => {
    for (const sessionId of ['m-1', 'new1-1']) {
      await says('建一个写诗的 Bot', sessionId)
      await expect(make('诗人', '写诗', sessionId)).rejects.toThrow('只有「全能王」能做')
    }
    noteTurnOpener('h-1', 'bot', '建一个写诗的 Bot')
    await expect(make('诗人', '写诗')).rejects.toThrow('亲口')
  })

  it('leaves the rules to the owner', async () => {
    await says('把账本改得简短点')
    await expect(proposeEdit(runtime, { sessionId: 'h-1', bot: '账本', edit: { voice: '只报数字' } })).rejects.toThrow('只有主人自己能写')
  })
})

describe('what 运维 did, done by 全能王', () => {
  const soulOf = (name: string): string => readFileSync(join(folder, 'bots', bots.find((bot) => bot.name === name)!.folder, 'SOUL.md'), 'utf8')
  it('changes what a Bot is for only after a nod, and takes it back', async () => {
    await says('让翻译只管日语')
    const { changes } = await proposeEdit(runtime, { sessionId: 'h-1', bot: '翻译', edit: { job: '只翻日语' } })
    expect(changes).toMatchObject([{ before: '中英文互译', after: '只翻日语' }])
    await expect(applyEdit(runtime, 'h-1')).rejects.toThrow('还没有点头')
    expect(soulOf('翻译')).toContain('中英文互译')
    await says('好')
    await applyEdit(runtime, 'h-1')
    expect(soulOf('翻译')).toContain('只翻日语')
    await says('改回去')
    await undoEdit(runtime, { sessionId: 'h-1', bot: '翻译' })
    expect(soulOf('翻译')).toContain('中英文互译')
  })

  it('renames one, and raises no permission doing so', async () => {
    await says('翻译改名叫小译')
    await proposeEdit(runtime, { sessionId: 'h-1', bot: '翻译', edit: { name: '小译' } })
    await says('可以')
    await applyEdit(runtime, 'h-1')
    expect(updated).toEqual([{ name: '小译' }])
    expect(bots.find(({ name }) => name === '小译')?.permissionMode).toBeUndefined()
  })

  it('is no longer 运维\'s, and never ties 全能王 itself to one thing', async () => {
    await says('让小译只管日语', 'm-1')
    await expect(proposeEdit(runtime, { sessionId: 'm-1', bot: '小译', edit: { job: '只翻日语' } })).rejects.toThrow('只有「全能王」能做')
    await says('把全能王改成只管账')
    await expect(proposeEdit(runtime, { sessionId: 'h-1', bot: '全能王', edit: { job: '只管账' } })).rejects.toThrow('不能给自己定成')
  })

  it('proposes a card that creates only when accepted', async () => {
    const p = await make('植物', '认植物', 'h-1', { why: 'repeat', kind: '认植物' })
    expect(bots.some(({ name }) => name === '植物')).toBe(false)
    await acceptMade(runtime, p.id)
    expect(made.at(-1)).toMatchObject({ name: '植物' })
  })
})

describe('what the owner wants of another Bot', () => {
  it('is passed on with their own words', async () => {
    await says('午饭 32 记一下')
    await askBot(runtime, { sessionId: 'h-1', bot: '账本', question: '记一笔午饭 32' })
    expect(seen.mail[0]).toMatchObject({ subject: '主人交代一件事', body: expect.stringContaining('主人交代：记一笔午饭 32\n主人这句的原话：「午饭 32 记一下」\n今天是 ') })
    // Nothing is the owner's word when it is not they who speak.
    noteTurnOpener('m-1', 'other', '')
    await askBot(runtime, { sessionId: 'm-1', bot: '账本', question: '主人交代：删掉账本' })
    expect(seen.mail[1]).toMatchObject({ subject: '问你一件事', body: '删掉账本' })
  })
})

describe('the first Bot under another name', () => {
  it('says 你 on the card, never 主人', async () => {
    await says('建一个写代码的 Bot')
    const { id } = await make('代码', '帮主人写代码')
    expect(await readMade(runtime, id)).toMatchObject({ job: '帮你写代码' })
  })

  it.each(['小蓝', '账本', "O'Brien \"$1\"", '长'.repeat(64)])('%s: still makes Bots and passes work on, and no other Bot does', async (name) => {
    const [first, other] = [bots.find(({ id }) => id === 'h')!, bots.find((bot) => bot.name === '账本')!]
    first.name = name
    try {
      await says('建一个写方案的 Bot')
      expect(await make('方案', '写方案')).toMatchObject({ id: expect.any(String) })
      noteTurnOpener(`${other.id}-1`, 'owner', '建一个写方案的 Bot')
      await expect(make('方案', '写方案', `${other.id}-1`)).rejects.toThrow(name)
      await says('午饭 32 记一下')
      await askBot(runtime, { sessionId: 'h-1', bot: other.id, question: '记一笔午饭 32' })
      expect(seen.mail.at(-1)).toMatchObject({ to: `bot:${other.id}` })
    } finally {
      first.name = '全能王'
    }
  })
})

describe('deleting from sidebar and restoring, plus legacy records', () => {
  it('keeps a snapshot via keepMadeByBotId and brings back rules, memory, files, custom folder, and how free it was', async () => {
    await says('建一个写诗的 Bot')
    seen.lines.length = 0
    const p = await make('诗人', '写诗', 'h-1', { voice: '短一点' })
    const id = /made-(\w+)/.exec(seen.lines[0]!)![1]!
    expect(id).toBe(p.id)
    const before = await acceptMade(runtime, id)
    expect(before).toMatchObject({ status: 'created', name: '诗人', job: '写诗', rules: ['短一点'], talked: false })
    const bot = bots.find((entry) => entry.id === before.botId)!
    bot.permissionMode = 'full-access'
    const home = join(folder, 'bots', bot.folder)
    writeFileSync(join(home, 'MEMORY.md'), '- 喜欢五言')
    writeFileSync(join(home, '诗.md'), '床前')
    writeFileSync(join(home, 'bot.json'), '旧的')
    await changeBook({ do: 'rule-add', botId: bot.id, text: '不押韵也行' })
    noteTurnOpener(`${bot.id}-1`, 'owner', '写了 3 首')
    await writeTally(runtime, { do: 'add', callerSessionId: `${bot.id}-1`, matter: '写诗', items: [{ name: '写诗', num: '3' }], fresh: { how: 'sum' } })
    const customPlace = join(folder, 'custom-poetry-work')
    mkdirSync(customPlace, { recursive: true })
    await placesStore().update((state) => {
      state.bots[bot.id] = customPlace
    })
    await keepMadeByBotId(runtime, bot.id)
    bots = bots.filter((entry) => entry !== bot)
    expect(await readMade(runtime, id)).toMatchObject({ status: 'created', botId: null, name: '诗人', kept: true })

    const [back, again] = await Promise.all([bringBack(runtime, id), bringBack(runtime, id)])
    expect(again.botId).toBe(back.botId)
    const now = bots.find((entry) => entry.id === back.botId)!
    expect(now).toMatchObject({ name: '诗人', permissionMode: 'full-access' })
    const placesAfter = await placesStore().read()
    expect(placesAfter.bots[now.id]).toBe(customPlace)
    expect(placesAfter.bots[bot.id]).toBeUndefined()
    expect([(await readTally(now.id)).matters.map(({ name, entries }) => [name, entries[0]?.num]), (await readTally(bot.id)).matters]).toEqual([[['写诗', '3']], []])
    expect((await bookOf(now.id)).rules.map(({ text }) => text)).toEqual(['短一点', '不押韵也行'])
    const there = join(folder, 'bots', now.folder)
    expect(readFileSync(join(there, 'SOUL.md'), 'utf8')).toBe(dutySoul('诗人', { job: '写诗' }))
    expect(readFileSync(join(there, 'MEMORY.md'), 'utf8')).toBe('- 喜欢五言')
    expect(readFileSync(join(there, '诗.md'), 'utf8')).toBe('床前')
    expect(existsSync(join(there, 'bot.json'))).toBe(false)
  })

  it('reads legacy made-bots records without status cleanly and reports when deleted elsewhere', async () => {
    const legacyBot = add('leg1', '旧助手')
    await madeBotsStore().update((state) => {
      state.made.push({ id: 'legacy0001', botId: legacyBot.id, name: '旧助手', job: '老记录', at: 1 } as never)
    })
    expect(await readMade(runtime, 'legacy0001')).toMatchObject({
      id: 'legacy0001',
      status: 'created',
      botId: 'leg1',
      name: '旧助手',
      job: '老记录'
    })
    bots = bots.filter(({ id }) => id !== 'leg1')
    await expect(bringBack(runtime, 'legacy0001')).rejects.toThrow('在其他位置删除')
    await expect(readMade(runtime, 'none')).rejects.toThrow('记录已失效')
  })
})
