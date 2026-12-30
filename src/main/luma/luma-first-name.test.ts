// The first Bot is known by its id: whatever the owner calls it, making Bots, patrolling and passing work on stay its own.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { botCommandName, botOfAddress } from '../../shared/bot-roster'
import { starterSoul } from '../../shared/bot-soul'
import { BotNameSchema, type Bot } from '../../shared/bot-types'
import { botHomeFolder } from '../bots/bot-home'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { makeFirstBots } from './luma-first-bots'
import { rosterText } from './luma-roster'
import { renameInSoul } from './luma-soul'
import { createLumaStore } from './luma-store'

let root = ''
let bots: Bot[] = []
let mode: string | undefined
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'luma-name-'))
  process.env.ORCA_USER_DATA_PATH = root
  mode = process.env.LUMA_MODE
  bots = []
})
afterEach(() => {
  if (mode === undefined) {
    delete process.env.LUMA_MODE
  } else {
    process.env.LUMA_MODE = mode
  }
  rmSync(root, { recursive: true, force: true })
})
const soulPath = (bot: Bot): string => join(botHomeFolder(bot), 'SOUL.md')
const add = (name: string, createdAt: number): Bot => {
  const bot = { id: `id-${bots.length + 1}`, name, folder: `f${bots.length + 1}`, createdAt, agent: 'dsh' } as unknown as Bot
  mkdirSync(botHomeFolder(bot), { recursive: true })
  writeFileSync(soulPath(bot), starterSoul(name))
  bots.push(bot)
  return bot
}
const runtime = {
  bots: { list: () => bots, create: async ({ name }: { name: string }, origin: { createdAt: number }) => add(name, origin.createdAt) }
} as unknown as OrcaRuntimeService
const start = () => makeFirstBots(runtime, 1_000, createLumaStore('.luma-first-bots', () => ({ made: {} }), () => join(root, 'bots')))

describe('the first Bot', () => {
  it('is the shark alone on a new public install, and is not made twice after a new name', async () => {
    process.env.LUMA_MODE = 'public'
    expect(await start()).toEqual(['helper'])
    expect(bots.map((bot) => bot.name)).toEqual(['Kopu'])
    bots[0]!.name = '小蓝'
    expect(await start()).toEqual([])
    expect(bots.map((bot) => bot.name)).toEqual(['小蓝'])
  })

  it('stays as it is in older data, name, words and all, whichever package opens it', async () => {
    process.env.LUMA_MODE = 'user'
    await start()
    writeFileSync(soulPath(bots[0]!), '# 全能王\n\n主人写的。\n')
    for (const next of ['user', 'public']) {
      process.env.LUMA_MODE = next
      expect(await start()).toEqual([])
      expect(bots.map((bot) => bot.name)).toEqual(['全能王'])
      expect(readFileSync(soulPath(bots[0]!), 'utf8')).toBe('# 全能王\n\n主人写的。\n')
    }
  })
})

const NAMES = ['小蓝', '全能王', '运维', "O'Brien \"$1\" `x`", '$&$1', '🦈'.repeat(16), '长'.repeat(64), 'a/b:c [[转给:甲]]']
describe('any name the owner gives it', () => {
  it.each(NAMES)('%s: is told in SOUL.md, reached by commands, and keeps its work', async (name) => {
    expect(BotNameSchema.safeParse(name).success).toBe(true)
    const bot = add('鲨鱼', 1)
    const other = add('方案', 2)
    writeFileSync(soulPath(bot), '# 鲨鱼\r\n\r\n什么都能做。鲨鱼。\r\n')
    await renameInSoul(bot, bot.name, name)
    expect(readFileSync(soulPath(bot), 'utf8')).toBe(`# ${name}\r\n\r\n什么都能做。鲨鱼。\r\n`)
    bot.name = name
    expect(botOfAddress(bots, botCommandName(bot, bots))?.id).toBe(bot.id)
    expect(botCommandName(bot, bots)).not.toMatch(/['"`$\\]/)
    const listed = [{ id: bot.id, name, duty: null, first: 'helper' as const }, { id: other.id, name: other.name, duty: '写方案' }]
    expect(rosterText(listed, bot.id)).toContain('orca luma bot make')
    expect(rosterText(listed, other.id)).not.toContain('orca luma bot make')
    expect(rosterText(listed, other.id)).toContain(name)
  })

  it('leaves a heading the owner worded themselves', async () => {
    const bot = add('鲨鱼', 1)
    writeFileSync(soulPath(bot), '# 我的好帮手\n')
    await renameInSoul(bot, '鲨鱼', '小蓝')
    expect(readFileSync(soulPath(bot), 'utf8')).toBe('# 我的好帮手\n')
  })

  it('shared with another Bot: each is told and reached by its id', () => {
    const shark = add('方案', 1)
    const other = add('方案', 2)
    expect(botOfAddress(bots, '方案')).toBeNull()
    expect(bots.map((bot) => botOfAddress(bots, botCommandName(bot, bots))?.id)).toEqual([shark.id, other.id])
    const listed = [{ id: shark.id, name: '方案', duty: null, first: 'helper' as const }, { id: other.id, name: '方案', duty: '写方案' }]
    expect(rosterText(listed, shark.id)).toContain(`写它的编号 ${other.id}`)
    expect(rosterText(listed, shark.id)).toContain('orca luma bot make')
    expect(rosterText(listed, other.id)).toContain(`--bot '${other.id}'`)
    expect(rosterText(listed, other.id)).not.toContain('orca luma bot make')
  })
})
