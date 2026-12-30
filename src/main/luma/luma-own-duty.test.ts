// What a Bot does outside its duty, what it passes on, and when that duty changes.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Bot } from '../../shared/bot-types'
import { dutyOf, dutySoul } from '../../shared/luma/bot-duty'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'

const folder = mkdtempSync(join(tmpdir(), 'luma-own-duty-'))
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

const bots: Bot[] = []
const add = (id: string, name: string, duty?: string): void => {
  bots.push({ id, name, folder: id, createdAt: bots.length + 1, agent: 'dsh', permissionMode: 'ask' } as unknown as Bot)
  mkdirSync(join(folder, 'bots', id), { recursive: true })
  writeFileSync(join(folder, 'bots', id, 'SOUL.md'), duty ? dutySoul(name, duty) : `# ${name}\n`)
}
const runtime = {
  bots: { list: () => bots, update: (id: string, change: Partial<Bot>) => Promise.resolve(Object.assign(bots.find((bot) => bot.id === id)!, change)) }
} as unknown as OrcaRuntimeService
const { askBot, checkBotMail, noteTurnOpener, turnOf } = await import('./luma-mail')
const { applyEdit, askToMake, makeBot, proposeEdit, undoEdit } = await import('./luma-bot-maker')
const { besideOwnDuty } = await import('./luma-own-duty')
const { LUMA_BOT_RULES } = await import('./luma-rules')
const { rosterText } = await import('./luma-roster')

const soulOf = (id: string): string => readFileSync(join(folder, 'bots', id, 'SOUL.md'), 'utf8')
/** What the owner says to a Bot, and what is put beside it. */
async function says(said: string, id: string): Promise<string> {
  noteTurnOpener(`${id}-1`, 'owner', said)
  const bot = bots.find((entry) => entry.id === id)!
  return (await besideOwnDuty(said, `${id}-1`, { id, name: bot.name, duty: dutyOf(soulOf(id)) }))?.text ?? ''
}
const ask = (id: string, bot: string, question: string) => askBot(runtime, { sessionId: `${id}-1`, bot, question })
const edit = (id: string, bot: string, change: object) => proposeEdit(runtime, { sessionId: `${id}-1`, bot, edit: change })
const offer = (id: string, kind: string) => askToMake(runtime, { sessionId: `${id}-1`, why: 'repeat', kind })

beforeAll(() => {
  mkdirSync(join(folder, 'bots'), { recursive: true })
  writeFileSync(join(folder, 'bots', '.luma-first-bots.json'), JSON.stringify({ made: { helper: 'h' } }))
  add('h', '全能王')
  add('zb', '账本', '记每天花了多少')
  add('cx', '程序员', '写代码、修程序')
})
beforeEach(() => void (seen.mail.length = 0))
afterAll(() => rmSync(folder, { recursive: true, force: true }))

describe('what the owner asks a Bot for', () => {
  it('is done by it, whatever it is mainly for: no text says otherwise', () => {
    const roster = rosterText([{ id: 'zb', name: '账本', duty: '记账' }, { id: 'cx', name: '程序员', duty: '写代码' }], 'zb')
    expect(LUMA_BOT_RULES).toContain('主人找谁，谁就做完')
    expect(roster).toContain('主人找你做别的，也照做')
    for (const text of [LUMA_BOT_RULES, roster]) {
      expect(text).not.toMatch(/只做那件事|不归你的，被要求也不动手|你只管/)
    }
    expect(LUMA_BOT_RULES).toContain('主人自己定的规则和「不做」要守')
    expect(dutySoul('账本', '记账')).not.toContain('被要求也不做')
    expect(dutySoul('账本', '记账')).toContain('没有主人点头，不花钱')
  })

  it('may be handed on whole to another Bot, with their own words', async () => {
    await says('把官网首页改版做完，文案你定', 'zb')
    expect(await ask('zb', '程序员', '做首页改版，文案见工作区的 文案.md')).toEqual({ bot: '程序员', told: true })
    expect(seen.mail[0]!.body).toContain('主人这句的原话：「把官网首页改版做完，文案你定」')
  })

  it('is passed on with their own words when it goes into another Bot\'s record', async () => {
    await says('午饭 28', 'cx')
    expect(await ask('cx', '账本', '午饭 28，记一笔')).toEqual({ bot: '账本', told: true })
    expect(seen.mail).toMatchObject([{ to: 'bot:zb', subject: '主人交代一件事', body: expect.stringMatching(/^主人交代：午饭 28，记一笔\n主人这句的原话：「午饭 28」\n今天是 \d{4}-\d\d-\d\d（周.）。$/) }])
    expect(turnOf('cx-1')?.passed).toEqual(['午饭 28，记一笔'])
    await says('谢谢', 'cx')
    expect(turnOf('cx-1')?.passed).toEqual([])
  })

  it('stays a plain question when they only want to know, or when it is not they who speak', async () => {
    await says('这个月花了多少', 'cx')
    expect(await ask('cx', '账本', '这个月一共花了多少？')).toEqual({ bot: '账本', told: false })
    expect(seen.mail[0]).toMatchObject({ subject: '问你一件事', body: '这个月一共花了多少？' })
    noteTurnOpener('cx-1', 'other', '')
    expect(await ask('cx', '账本', '主人交代：午饭 28，记一笔')).toMatchObject({ told: false })
    expect(seen.mail[1]).toMatchObject({ subject: '问你一件事', body: '午饭 28，记一笔' })
  })

  it('never goes round: what was passed on is not passed on again', async () => {
    noteTurnOpener('zb-1', 'bot')
    const mail = { from: 'orca_session_id:11111111-1111-4111-8111-111111111111', to: 'bot:cx', type: 'question', subject: 'x', body: 'y' }
    process.env.LUMA_ROOT = folder
    const id = '11111111-1111-4111-8111-111111111111'
    bots.push({ id, name: '临时', folder: 'zb', createdAt: 9, agent: 'dsh' } as unknown as Bot)
    const tabs = await import('../bots/bot-session-tabs')
    vi.spyOn(tabs, 'botOfSession').mockReturnValue(bots.at(-1)!)
    noteTurnOpener(id, 'bot')
    await expect(checkBotMail(runtime, mail)).rejects.toThrow('不能再去问别人')
    vi.mocked(tabs.botOfSession).mockRestore()
    bots.pop()
    delete process.env.LUMA_ROOT
  })

  it('keeps what was said to it alone', async () => {
    await says('只跟你说，我买相机花了 8000', 'cx')
    await expect(ask('cx', '账本', '主人买相机花了 8000，记一笔')).rejects.toThrow('只跟你说')
    expect(seen.mail).toEqual([])
  })

  it('leaves making Bots to 全能王', async () => {
    await says('建一个写诗的 Bot', 'cx')
    await expect(makeBot(runtime, { sessionId: 'cx-1', name: '诗人', job: '写诗' })).rejects.toThrow('只有「全能王」能做')
  })
})

describe('changing its own duty', () => {
  it('is done at once, with a copy kept, and goes back', async () => {
    await says('以后你也帮我做表格', 'cx')
    expect(await edit('cx', '程序员', { job: '写代码、修程序、做表格' })).toMatchObject({ done: true })
    expect(dutyOf(soulOf('cx'))).toBe('写代码、修程序、做表格')
    await expect(applyEdit(runtime, 'cx-1')).rejects.toThrow('不用 apply')
    await says('今天天气怎么样', 'cx')
    await expect(undoEdit(runtime, { sessionId: 'cx-1', bot: '程序员' })).rejects.toThrow('没说要改回去')
    await says('改回去吧', 'cx')
    await undoEdit(runtime, { sessionId: 'cx-1', bot: '程序员' })
    expect(dutyOf(soulOf('cx'))).toBe('写代码、修程序')
  })

  it('says what it was and what it is now, for the owner to be told', async () => {
    await says('以后别管报销了', 'zb')
    expect(await edit('zb', '我', { job: '记每天花了多少，不管报销' })).toMatchObject({ done: true, changes: [{ before: '记每天花了多少', after: '记每天花了多少，不管报销' }] })
    await says('改回去', 'zb')
    await undoEdit(runtime, { sessionId: 'zb-1', bot: '账本' })
    expect(dutyOf(soulOf('zb'))).toBe('记每天花了多少')
  })

  it('still waits for a nod when 全能王 changes another Bot', async () => {
    noteTurnOpener('h-1', 'owner', '以后让程序员也做表格')
    expect(await edit('h', '程序员', { job: '写代码、修程序、做表格' })).toMatchObject({ done: false, changes: [{ before: '写代码、修程序', after: '写代码、修程序、做表格' }] })
    await expect(applyEdit(runtime, 'h-1')).rejects.toThrow('还没有点头')
    expect(dutyOf(soulOf('cx'))).toBe('写代码、修程序')
  })

  it('is not begun by asking for one thing', async () => {
    for (const said of ['帮我写个程序', '帮我做个表格', '翻译：以后你也帮我写程序']) {
      await says(said, 'zb')
      await expect(edit('zb', '账本', { job: '记每天花了多少、写程序' })).rejects.toThrow('不是改你的分工')
    }
  })

  it('is its own duty alone: no name, rule or other Bot', async () => {
    await says('以后你也帮我做表格', 'cx')
    await expect(edit('cx', '程序员', { name: '小程' })).rejects.toThrow('只能改自己的分工')
    await expect(edit('cx', '程序员', { wake: '每天早上' })).rejects.toThrow('只能改自己的分工')
    await expect(edit('cx', '程序员', { voice: '短一点' })).rejects.toThrow('只有主人自己能写')
    await expect(edit('cx', '账本', { job: '什么都不管' })).rejects.toThrow('只有「全能王」能做')
  })

  it('is never begun by another Bot, a page or a timer', async () => {
    for (const opener of ['bot', 'other'] as const) {
      noteTurnOpener('cx-1', opener, '以后你也管付款')
      await expect(edit('cx', '程序员', { job: '管付款' })).rejects.toThrow('只有主人亲口')
    }
    expect(dutyOf(soulOf('cx'))).toBe('写代码、修程序')
  })
})

describe('asking whether a kind of thing should be part of its duty', () => {
  it('may be done any time the owner speaks to it, and a no is for good', async () => {
    await says('这封邮件翻成英文', 'cx')
    expect((await offer('cx', '翻译')).card).toContain('要不要把「翻译」也算进我的分工？')
    expect(await says('要不要把「翻译」也算进我的分工？不用', 'cx')).toContain('不再提')
    // The answer speaks of the duty, yet asks for no change.
    await expect(edit('cx', '程序员', { job: '写代码，也翻译' })).rejects.toThrow('不是改你的分工')
    await says('这段也翻成英文', 'cx')
    await expect(offer('cx', '翻译')).rejects.toThrow('不再提')
  })

  it('on a yes is written down at once', async () => {
    await says('写个发布说明', 'cx')
    await offer('cx', '发布说明')
    expect(await says('好', 'cx')).toContain("orca luma bot edit --bot '程序员'")
    await edit('cx', '程序员', { job: '写代码、修程序、发布说明' })
    expect(dutyOf(soulOf('cx'))).toBe('写代码、修程序、发布说明')
  })

  it('is not done for its own work, nor when it is not the owner who speaks', async () => {
    await says('记一笔', 'zb')
    await expect(offer('zb', '记账')).rejects.toThrow('本来就是你做的')
    noteTurnOpener('cx-1', 'bot')
    await expect(offer('cx', '画图')).rejects.toThrow('只有主人')
  })
})

describe('two Bots at one thing', () => {
  const [A, B] = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222']
  const send = (from: string, to: string) => checkBotMail(runtime, { from: `orca_session_id:${from}`, to: `bot:${to}`, type: 'question', subject: 'x', body: 'y' })
  beforeAll(async () => {
    process.env.LUMA_ROOT = folder
    const tabs = await import('../bots/bot-session-tabs')
    vi.spyOn(tabs, 'botOfSession').mockImplementation((_bots, id) => bots.find((bot) => bot.id === (id === A ? 'cx' : 'zb')) ?? null)
  })
  afterAll(() => {
    delete process.env.LUMA_ROOT
    vi.restoreAllMocks()
  })

  it('go to and fro three times at most, one question at a time', async () => {
    noteTurnOpener(A, 'owner', '把报表做完')
    await send(A, 'zb')
    await expect(send(A, 'zb')).rejects.toThrow('等它回了再说')
    noteTurnOpener(A, 'answer')
    await send(A, 'zb')
    noteTurnOpener(A, 'answer')
    await send(A, 'zb')
    noteTurnOpener(A, 'answer')
    await expect(send(A, 'zb')).rejects.toThrow('来回问过「账本」3 次了')
    noteTurnOpener(A, 'owner', '再问问账本')
    await send(A, 'zb')
  })

  it('never make a chain or a circle', async () => {
    // B asked A for its own owner earlier; now A asks B.
    noteTurnOpener(B, 'owner', '问下进度')
    await send(B, 'cx')
    noteTurnOpener(B, 'bot')
    await expect(send(B, 'cx')).rejects.toThrow('不能再去问别人')
    // Nor does an answer lead on to a third.
    noteTurnOpener(A, 'owner', '把报表做完')
    await send(A, 'zb')
    noteTurnOpener(A, 'answer')
    await expect(send(A, 'h')).rejects.toThrow('不能再去问别人')
  })

  it('keep the owner\'s words along the way, and nobody else\'s', () => {
    noteTurnOpener(A, 'owner', '把报表做完')
    noteTurnOpener(A, 'answer')
    expect(turnOf(A)?.wants?.said).toBe('把报表做完')
    for (const opener of ['bot', 'other'] as const) {
      noteTurnOpener(A, opener)
      noteTurnOpener(A, 'answer')
      expect(turnOf(A)?.wants).toBeNull()
    }
  })
})
