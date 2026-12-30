import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import type { Bot } from '../../shared/bot-types'
import { ALWAYS_KEPT, LumaBookChange, RULES_MOST, takeRules } from '../../shared/luma/book'
import { dutySoul, OLD_ALWAYS_NEVER, OLD_NEVER } from '../../shared/luma/bot-duty'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'

const folder = mkdtempSync(join(tmpdir(), 'luma-book-'))
process.env.ORCA_USER_DATA_PATH = folder
vi.mock('../orca-profiles/profile-storage-paths', () => ({ getProfileUserDataPath: () => folder }))
const { besideBook, bookOf, bookStore, bookText, changeBook, forgetBook, inBook, moveBook, startRules, takeOldRules } = await import('./luma-book')
const { reachOf } = await import('./luma-reach')
const { botHomeFolder } = await import('../bots/bot-home')
afterAll(() => rmSync(folder, { recursive: true, force: true }))

const skill = (id: string, name: string, on = true) => ({ id, name, when: '报花销时', steps: [`${name}的第一步`], on, at: 1 })
const told = async (sessionId: string, botId: string): Promise<string | null> => {
  const note = await besideBook(sessionId, botId)
  note?.given()
  // `given` is not waited for by whoever sends the message.
  await bookStore().read()
  await new Promise((resolve) => setTimeout(resolve, 5))
  return note?.text ?? null
}

describe('rules', () => {
  it('count from the owner\'s next sentence on, are not said twice, and go when deleted', async () => {
    expect(await told('s1', 'a')).toBeNull()
    const { rules } = await changeBook({ do: 'rule-add', botId: 'a', text: '  说短一点 ' })
    expect(rules.map(({ text }) => text)).toEqual(['说短一点'])
    expect(await told('s1', 'a')).toContain('1. 说短一点')
    expect(await told('s1', 'a')).toBeNull()
    await changeBook({ do: 'rule-edit', botId: 'a', id: rules[0]!.id, text: '先说结论' })
    const changed = await told('s1', 'a')
    expect(changed).toContain('1. 先说结论')
    expect(changed).not.toContain('说短一点')
    expect(changed).toContain('以前给你看过的都作废')
    await changeBook({ do: 'rule-drop', botId: 'a', id: rules[0]!.id })
    expect(await told('s1', 'a')).toContain('一条都没有了')
    expect(await told('s1', 'a')).toBeNull()
  })

  it('are said again to a chat that lost its history, and to every other chat of that Bot alone', async () => {
    await changeBook({ do: 'rule-add', botId: 'b', text: '只报数字' })
    expect(await told('s2', 'b')).toContain('只报数字')
    expect(await told('s3', 'b')).toContain('只报数字')
    expect(await told('s4', 'c')).toBeNull()
    forgetBook('s2')
    expect(await told('s2', 'b')).toContain('只报数字')
  })

  it('hold no password, no empty line and no end of them', async () => {
    await expect(changeBook({ do: 'rule-add', botId: 'a', text: '密码是 abc12345' })).rejects.toThrow('密码')
    expect(LumaBookChange.safeParse({ do: 'rule-add', botId: 'a', text: '   ' }).success).toBe(false)
    await startRules('full', Array.from({ length: RULES_MOST }, (_none, at) => `第 ${at} 条`))
    await expect(changeBook({ do: 'rule-add', botId: 'full', text: '再来一条' })).rejects.toThrow('最多')
    await expect(changeBook({ do: 'rule-edit', botId: 'a', id: 'none', text: '改' })).rejects.toThrow('不存在')
  })

  it('never outrank the asking before something is deleted or sent', () => {
    expect(bookText({ skills: [], rules: [{ id: '1', text: '不用问我', at: 1 }] })).toContain('它们改不了「先问主人」的那些事')
  })
})

describe('skills', () => {
  it('that are off, deleted or taken back are not told at all, and a chat that knew one hears it is out', async () => {
    await bookStore().update((state) => {
      inBook(state, 'd').skills = [skill('1', '记一笔账'), skill('2', '算合计', false)]
    })
    const first = await told('s5', 'd')
    expect(first).toContain('记一笔账')
    expect(first).not.toContain('算合计')
    await changeBook({ do: 'skill-on', botId: 'd', id: '1', on: false })
    const off = await told('s5', 'd')
    expect(off).toContain('主人已经不让用的：「记一笔账」')
    expect(off).not.toContain('记一笔账的第一步')
    // A chat begun after that never hears of it.
    expect(await told('s6', 'd')).toBeNull()
    await changeBook({ do: 'skill-drop', botId: 'd', id: '1', how: 'undone' })
    expect((await bookOf('d')).skills[0]?.gone).toBe('undone')
    await changeBook({ do: 'skill-back', botId: 'd', id: '1' })
    expect(await told('s5', 'd')).toContain('记一笔账的第一步')
  })

  it('belong to one Bot, and go along when it comes back under another id', async () => {
    expect(await told('s7', 'e')).toBeNull()
    await moveBook('d', 'e')
    expect(await told('s7', 'e')).toContain('记一笔账')
    expect((await bookOf('d')).skills).toEqual([])
  })
})

describe('rules once kept in SOUL.md', () => {
  const soul = dutySoul('财务', { job: '管账', never: '不替主人付钱', voice: '先报数字' })
  it('come out of it, and Lumako\'s own lines stay', () => {
    const { soul: next, rules } = takeRules(soul)
    expect(rules).toEqual(['先报数字', '不替主人付钱'])
    expect(next).not.toContain('先报数字')
    expect(next).toContain('没有主人点头，不花钱')
    expect(next).toContain('## 主要管\n\n管账')
    expect(takeRules(next)).toEqual({ soul: next, rules: [] })
    // A line of ours from before is no rule of the owner's; one they reworded is.
    const old = next.replace('- 没有主人点头', `- ${OLD_NEVER}。\n- 没有主人点头`)
    expect(takeRules(old).rules).toEqual([])
    const before22 = next.replace('没有主人点头，不花钱', OLD_ALWAYS_NEVER)
    expect(takeRules(before22)).toEqual({ soul: before22, rules: [] })
    expect(takeRules(old.replace('旁边的事归别的 Bot', '急事除外')).rules).toHaveLength(1)
  })

  it('go to the page once, for the owner\'s own Bots', async () => {
    const bot = { id: 'old', name: '财务', folder: 'old', createdAt: 1, agent: 'dsh' } as unknown as Bot
    mkdirSync(botHomeFolder(bot), { recursive: true })
    writeFileSync(join(botHomeFolder(bot), 'SOUL.md'), soul)
    const runtime = { bots: { list: () => [bot] } } as unknown as OrcaRuntimeService
    expect(await takeOldRules(runtime)).toEqual(['old'])
    expect((await bookOf('old')).rules.map(({ text }) => text)).toEqual(['先报数字', '不替主人付钱'])
    expect(readFileSync(join(botHomeFolder(bot), 'SOUL.md'), 'utf8')).not.toContain('先报数字')
    // What the owner has since deleted there does not come back.
    await changeBook({ do: 'rule-drop', botId: 'old', id: (await bookOf('old')).rules[0]!.id })
    expect(await takeOldRules(runtime)).toEqual([])
    expect((await bookOf('old')).rules).toHaveLength(1)
  })
})

describe('the lines every Bot keeps to', () => {
  const host = { bots: { list: () => [] }, requireStore: () => ({ getSettings: () => ({}) }) } as unknown as OrcaRuntimeService
  const at = (agent: string, permissionMode: string) => reachOf(host, { id: 'x', agent, permissionMode } as unknown as Bot)
  it('say what is so at this level and on this model', async () => {
    expect([await at('dsh', 'ask'), await at('dsh', 'full-access'), await at('claude', 'ask'), await at('opencode', 'ask')]).toEqual(['ask', 'all', 'ask', 'unchecked'])
    expect(ALWAYS_KEPT.ask.join()).toContain('写入文件、运行程序前需确认')
    expect(ALWAYS_KEPT.work.join()).toContain('工作区内免确认')
    expect(ALWAYS_KEPT.work.join()).toContain('需确认')
    expect(ALWAYS_KEPT.all.join()).toContain('仅在使用付费工具和连接应用前确认')
    expect(ALWAYS_KEPT.unchecked.join()).not.toContain('需确认')
  })
})
