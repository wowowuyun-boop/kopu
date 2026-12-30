import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Bot } from '../../shared/bot-types'
import { starterSoul } from '../../shared/bot-soul'
import { dutyOf, dutySoul, OLD_NEVER, readSection, withSection } from '../../shared/luma/bot-duty'
import { readReferMarks } from '../../shared/luma/refer-marks'
import { botHomeFolder } from '../bots/bot-home'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { makeFirstBots, renewSouls } from './luma-first-bots'
import { rosterText } from './luma-roster'
import { createLumaStore } from './luma-store'
import { saveSoul, undoDuty, undoSoul } from './luma-soul'
import { savedRows } from './luma-undo'
import { agrees, pathsSaid } from './luma-words'

describe('the Bot Luma comes with', () => {
  let root = ''
  let bots: Bot[] = []
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'luma-first-'))
    process.env.ORCA_USER_DATA_PATH = root
    bots = []
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))
  const add = (name: string, createdAt: number): Bot => {
    const bot = { id: name, name, folder: name, createdAt, agent: 'dsh' } as unknown as Bot
    mkdirSync(botHomeFolder(bot), { recursive: true })
    writeFileSync(join(botHomeFolder(bot), 'SOUL.md'), starterSoul(name))
    bots.push(bot)
    return bot
  }
  const runtime = {
    bots: {
      list: () => bots,
      create: async ({ name }: { name: string }, origin: { createdAt: number }) => add(name, origin.createdAt)
    }
  } as unknown as OrcaRuntimeService
  // A store of its own each time, as after a restart.
  const start = () =>
    makeFirstBots(runtime, 1_000, createLumaStore('.luma-first-bots', () => ({ made: {} }), () => join(root, 'bots')))

  it('is made once on a new install, the one that takes anything alone', async () => {
    expect(await start()).toEqual(['helper'])
    expect(await start()).toEqual([])
    expect(bots.map((bot) => [bot.name, bot.createdAt])).toEqual([['全能王', 1_000]])
    expect(dutyOf(readFileSync(join(botHomeFolder(bots[0]!), 'SOUL.md'), 'utf8'))).toBeNull()
  })

  it('lose the line about a button that is gone, and nothing the owner wrote', async () => {
    const kept = '# 全能王\r\n\r\n## 怎么做事\r\n\r\n'
    const ours = '- 有专管的 Bot 时不抢它的活：只是问一句的，用它记得的直接答；要动手、要记账、要一直管下去的，先答一两句，再说「这事归『财务』管，点下面的按钮就转过去」，最后单独一行写 `[[转给:财务]]`。'
    const own = '- 主人自己写的：点下面的按钮就转过去，写 `[[转给:财务]]`。\r\n'
    const path = (bot: Bot): string => join(botHomeFolder(bot), 'SOUL.md')
    const [first, second] = [add('全能王', 1), add('甲', 2)]
    writeFileSync(path(first), `${kept}${ours}\r\n${own}`)
    // One word of the owner's in the line, and it is the owner's line.
    const changed = `${kept}${ours.replace('财务', '账本')}\r\n`
    writeFileSync(path(second), changed)
    expect(await renewSouls(runtime)).toEqual(['全能王'])
    expect(readFileSync(path(first), 'utf8')).toBe(`${kept}${own}`)
    expect(readFileSync(path(second), 'utf8')).toBe(changed)
    expect((await savedRows()).map((row) => row.path)).toEqual([path(first)])
    expect(await renewSouls(runtime)).toEqual([])
  })

  describe('an older Bot that was held to one thing', () => {
    const path = (bot: Bot): string => join(botHomeFolder(bot), 'SOUL.md')
    const older = (name: string, never = OLD_NEVER): string =>
      dutySoul(name, '记每天花了多少').replace('## 主要管', '## 只管一件事').replace('- 没有主人点头', `- ${never}。\n- 没有主人点头`)

    it('untouched: loses our old sentence and heading, once, with a copy kept', async () => {
      const bot = add('账本一', 1)
      writeFileSync(path(bot), older('账本一'))
      expect(await renewSouls(runtime)).toEqual(['账本一'])
      expect(readFileSync(path(bot), 'utf8')).toBe(dutySoul('账本一', '记每天花了多少'))
      expect((await savedRows()).filter((row) => row.path === path(bot))).toHaveLength(1)
      // Put back by hand, it is the owner's.
      writeFileSync(path(bot), older('账本一'))
      expect(await renewSouls(runtime)).toEqual([])
      expect(readFileSync(path(bot), 'utf8')).toBe(older('账本一'))
    })

    it('changed by the owner: their words stay to the letter, ours beside them go', async () => {
      const bot = add('账本二', 1)
      const own = '不归上面管的事，被要求也不做，急事除外'
      const crlf = `${older('账本二', own)}- 周末的账不记。\n`.replaceAll('\n', '\r\n')
      writeFileSync(path(bot), crlf)
      expect(await renewSouls(runtime)).toEqual(['账本二'])
      expect(readFileSync(path(bot), 'utf8')).toBe(crlf.replace('## 只管一件事', '## 主要管'))
    })

    it('written by the owner by hand: not one letter changes, even under a heading like ours', async () => {
      const bot = add('账本三', 1)
      const own = '# 账本三\n\n## 只管一件事\n\n只记账，别的一概不做\n\n## 我的话\n\n- 不归你的别做。\n'
      writeFileSync(path(bot), own)
      expect(await renewSouls(runtime)).toEqual([])
      expect(readFileSync(path(bot), 'utf8')).toBe(own)
      expect((await savedRows()).some((row) => row.path === path(bot))).toBe(false)
      expect(dutyOf(own)).toBe('只记账，别的一概不做')
    })

    it('is not taken back to those sentences by 「改回去」', async () => {
      const bot = add('账本四', 1)
      writeFileSync(path(bot), older('账本四'))
      await renewSouls(runtime)
      await expect(undoSoul(bot)).rejects.toThrow('没有改动前的留底')
      await expect(undoDuty(bot)).rejects.toThrow('没有改过')
      await saveSoul(bot, withSection(readFileSync(path(bot), 'utf8'), '账本四', 'job', '记账，也写程序'))
      const changed = readFileSync(path(bot), 'utf8').replace('# 账本四', '# 小账')
      await saveSoul(bot, changed)
      // The duty alone goes back, and forward again.
      expect(await undoDuty(bot)).toBe(changed.replace('记账，也写程序', '记每天花了多少'))
      expect(await undoDuty(bot)).toBe(changed)
    })
  })

  it('leaves the 运维 of an older install where it is, and makes no other', async () => {
    const [first, second] = [add('全能王', 1), add('运维', 2)]
    mkdirSync(join(root, 'bots'), { recursive: true })
    writeFileSync(join(root, 'bots', '.luma-first-bots.json'), JSON.stringify({ made: { helper: first.id, maker: second.id } }))
    const own = '# 运维\n\n主人自己改过的\n'
    writeFileSync(join(botHomeFolder(second), 'SOUL.md'), own)
    expect(await start()).toEqual([])
    expect(bots).toEqual([first, second])
    expect(readFileSync(join(botHomeFolder(second), 'SOUL.md'), 'utf8')).toBe(own)
  })

  it('joins older Bots at the end, and stays deleted', async () => {
    add('财务', 50)
    add('行程', 90)
    await start()
    expect(bots.toSorted((a, b) => b.createdAt - a.createdAt).map((bot) => bot.name)).toEqual(['行程', '全能王', '财务'])
    bots = bots.filter((bot) => bot.name !== '全能王')
    expect(await start()).toEqual([])
    expect(bots.map((bot) => bot.name)).toEqual(['财务', '行程'])
  })
})

describe('making and changing a Bot', () => {
  it('writes four sections, with what always holds under what it never does', () => {
    const soul = dutySoul('财务', { job: '管账', never: '不替主人付钱；行程的事不管。', voice: '先报数字' })
    expect(readSection(soul, 'never')).toBe('- 不替主人付钱。\n- 行程的事不管。\n- 没有主人点头，不花钱。')
    expect(readSection(soul, 'voice')).toBe('- 先报数字。')
    const changed = withSection(soul, '财务', 'voice', '只报数字，一句话说完')
    expect(readSection(changed, 'voice')).toBe('- 只报数字，一句话说完。')
    expect(readSection(changed, 'wake')).toBe(readSection(soul, 'wake'))
    expect(changed.match(/^## /gm)).toHaveLength(4)
  })

  it('takes only a plain nod for a yes', () => {
    expect(['好', '行，改吧', '可以的', '就这样', '嗯嗯'].map(agrees)).toEqual([true, true, true, true, true])
    expect(['不行', '好，不过再活泼点', '先等等', '可以换个说法吗？', '今天天气怎么样', '再短点'].map(agrees)).toEqual([false, false, false, false, false, false])
  })

  it('sends work nobody has to the one that takes anything, never to a Bot with no duty', () => {
    const text = rosterText([{ id: 'a', name: '财务', duty: '管账' }, { id: 'h', name: '全能王', duty: null, first: 'helper' }, { id: 'm', name: '运维', duty: '建 Bot', first: 'maker' }, { id: 'x', name: '1', duty: null }], 'a')
    expect(text).toContain('全能王（什么都能做）')
    expect(text).toContain('1（没限定职责）')
    expect(text).toContain('建 Bot、改别的 Bot 归「全能王」')
    expect(rosterText([{ id: 'a', name: '财务', duty: '管账' }], 'a')).toContain('由主人自己在界面里做')
    // Nobody is sent to 运维 any more, least of all by the one that does its work now.
    const all = [{ id: 'h', name: '全能王', duty: null, first: 'helper' as const }, { id: 'm', name: '运维', duty: '建 Bot、改 Bot：定分工', first: 'maker' as const }]
    expect(rosterText(all, 'h')).toContain('运维（现在没有专门的活）')
    expect(rosterText(all, 'h')).not.toContain('orca luma patrol')
    expect(rosterText(all, 'm')).toContain('建 Bot、改别的 Bot 归「全能王」')
    expect(rosterText(all, 'm')).not.toContain('orca luma patrol')
  })

  it('shows a way to the Bot just made', () => {
    expect(readReferMarks('建好了。\n[[打开:财务]]')).toEqual({ text: '建好了。', to: [], make: null, open: ['财务'] })
  })
})

it('finds the paths in what the owner says, spaces and Chinese around them', () => {
  const there = (path: string): boolean => ['C:\\我的 文件\\合同.docx', 'D:\\账', 'D:\\'].includes(path)
  expect(pathsSaid('看下 C:\\我的 文件\\合同.docx，再看 D:\\账 里的', there)).toEqual(['C:\\我的 文件\\合同.docx', 'D:\\账'])
  expect(pathsSaid('网址 https://a.com/b 和 E:\\没有', there)).toEqual([])
})
