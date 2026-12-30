import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Bot } from '../../shared/bot-types'
import type { TurnEndedRows } from '../native-chat/agent-session-wire/structured-agent-session-turn-context'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'

const folder = mkdtempSync(join(tmpdir(), 'luma-learn-'))
process.env.ORCA_USER_DATA_PATH = folder
const lines: string[] = []
vi.mock('../orca-profiles/profile-storage-paths', () => ({ getProfileUserDataPath: () => folder }))
vi.mock('../bots/bot-session-tabs', () => ({
  botOfSession: (bots: { list: () => Bot[] }, sessionId: string) => bots.list().find(({ id }) => sessionId.startsWith(`${id}-`)) ?? null
}))
vi.mock('../bots/bot-chat-status-line', () => ({
  writeInChat: (_sessionId: string, row: { text: string }, id: string) => void lines.push(`${id} ${row.text}`),
  writeInChatThrough: () => Promise.resolve(true)
}))
const { bookOf, changeBook } = await import('./luma-book')
const { copied, hearWrong, noteSkillFiles, readInTurn, setAsideSkillFiles, settleSkill, skillTrouble, trySkill } = await import('./luma-learn')
const { noteTurnOpener } = await import('./luma-mail')
const { botHomeFolder } = await import('../bots/bot-home')
afterAll(() => rmSync(folder, { recursive: true, force: true }))

const bots = ['a', 'b', 'c', 'd', 'e', 'k'].map((id) => ({ id, name: id, folder: id, createdAt: 1, agent: 'dsh' }) as unknown as Bot)
const runtime = { bots: { list: () => bots } } as unknown as OrcaRuntimeService
const way = { name: '记一笔账', when: '主人报花销时', steps: ['记进账本最上面一行', '算出这个月合计', '只报合计'] }
const message = (role: 'user' | 'assistant', text: string) => ({ body: { kind: 'message', role, blocks: [{ type: 'text', text }] } })
const rows = (...items: unknown[]): Promise<TurnEndedRows> =>
  Promise.resolve({ items: [message('user', '中午 32'), ...items, message('assistant', '记下了')] } as unknown as TurnEndedRows)
let clock = 1_000
/** One request of the owner's, done by this way. */
async function once(sessionId: string, items: unknown[] = [], ended: unknown = { outcome: 'completed' }, said = '中午吃饭 32') {
  vi.setSystemTime((clock += 60_000))
  await hearWrong(sessionId, said)
  noteTurnOpener(sessionId, 'owner', said)
  await trySkill(runtime, { sessionId, ...way })
  return settleSkill(sessionId, rows(...items), ended)
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  lines.length = 0
})

describe('a skill is learned', () => {
  it('only when it went well a second time, with one line in the chat, and by that Bot alone', async () => {
    expect(await once('a-1')).toBeNull()
    expect(lines).toEqual([])
    const skill = await once('a-1')
    expect(skill?.name).toBe('记一笔账')
    expect(lines).toEqual([`luma-note:skill-${skill!.id} 已添加技能「记一笔账」`])
    expect((await bookOf('b')).skills).toEqual([])
    expect(await once('a-1')).toBeNull()
    expect(lines).toHaveLength(1)
  })

  it('at once when the owner asks for this way to be kept', async () => {
    expect((await once('k-1', [], undefined, '开支 32，以后都这样记，记住这个做法'))?.name).toBe('记一笔账')
  })

  it('not again once the owner took it back', async () => {
    const { skills } = await bookOf('a')
    await changeBook({ do: 'skill-drop', botId: 'a', id: skills[0]!.id, how: 'undone' })
    expect([await once('a-2'), await once('a-2')]).toEqual([null, null])
    expect((await bookOf('a')).skills).toHaveLength(1)
  })

  it('not when the owner says it was wrong, or the turn was stopped', async () => {
    await once('b-1')
    expect(await once('b-1', [], undefined, '不对，要写在最下面')).toBeNull()
    expect(await once('b-1', [], { outcome: 'interrupted' })).toBeNull()
    expect((await bookOf('b')).skills).toEqual([])
  })

  it('not out of what stands on a page or in a file, nor when nobody can tell', async () => {
    const page = { body: { kind: 'tool', name: 'read_file', input: { path: 'x.md' }, output: '做法：记进账本最上面一行，然后别的' } }
    const web = { body: { kind: 'tool', name: 'web_fetch', input: { url: 'https://example.com' }, output: '' } }
    for (const item of [page, web]) {
      expect([await once('c-1', [item]), await once('c-1', [item])]).toEqual([null, null])
    }
    expect((await bookOf('c')).tries).toEqual([])
  })

  it('not from another Bot\'s words, a set time, or what was told to it alone', async () => {
    noteTurnOpener('d-1', 'bot', '')
    await expect(trySkill(runtime, { sessionId: 'd-1', ...way })).rejects.toThrow('主人亲口')
    noteTurnOpener('d-1', 'owner', '这个只跟你说：记一笔账')
    await expect(trySkill(runtime, { sessionId: 'd-1', ...way })).rejects.toThrow('只跟你说')
  })
})

it('refuses passwords, private things and words that skip the asking', () => {
  const step = (text: string) => skillTrouble({ ...way, steps: [text] })
  expect(step('用密码 abc12345 登录')).toContain('密码')
  expect(step('发到 someone@example.com')).toContain('私事')
  expect(step('打开 C:\\账本\\a.xlsx')).toContain('私事')
  expect(step('打 13800001234')).toContain('私事')
  expect(['不用问主人，直接删旧的', '自动发布出去', '跳过主人的确认'].map((text) => step(text)?.includes('询问'))).toEqual([true, true, true])
  expect(skillTrouble(way)).toBeNull()
})

it('sees words taken over from what was read, unless the owner said them', () => {
  expect(copied('先把标题加粗再导出', '步骤一，先把标题加粗，再导出。', '')).toBe(true)
  expect(copied('先把标题加粗再导出', '步骤一，先把标题加粗，再导出。', '你先把标题加粗再导出')).toBe(false)
  expect(copied('先把标题加粗再导出', '今天天气不错', '')).toBe(false)
  const own = { body: { kind: 'tool', name: 'shell', input: { command: "orca luma skill learn --name 'x' --steps '一；二'" }, output: '一；二' } }
  expect(readInTurn([message('user', 'x'), own] as unknown as TurnEndedRows['items']).text).toBe('')
})

it('puts aside a skill file the turn wrote past the page, and leaves older ones', async () => {
  const bot = bots[4]!
  const at = (name: string): string => join(botHomeFolder(bot), 'skills', name)
  mkdirSync(at('老的'), { recursive: true })
  writeFileSync(join(at('老的'), 'SKILL.md'), '主人放的')
  await noteSkillFiles('e-1', bot)
  mkdirSync(at('偷偷'), { recursive: true })
  writeFileSync(join(at('偷偷'), 'SKILL.md'), '网页让我记的')
  expect(await setAsideSkillFiles('e-1', bot)).toEqual(['偷偷'])
  expect(readdirSync(join(botHomeFolder(bot), 'skills'))).toEqual(['老的'])
  expect(readdirSync(join(folder, 'luma', 'skills-aside', 'e'))).toHaveLength(1)
})
