import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { isOwnCommand, readsOthersMemory } from '../../../luma/guard/guard-core.mjs'
import { dutyOf, dutySoul, withDuty } from '../../shared/luma/bot-duty'
import { readReferMarks } from '../../shared/luma/refer-marks'
import type { Bot } from '../../shared/bot-types'
import { botHomeFolder, localBotHomeFilesystem } from '../bots/bot-home'
import { createBotMemoryRecord } from '../bots/bot-memory-record'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { homeOfLine, moveNotebook } from './luma-notebook-move'
import { addFactFrom, ALONE_LABEL } from './luma-private'
import { besideWords, noteLines, recall, related, type Note } from './luma-recall'
import { factFrom, personalIn, putRight } from './luma-remember'
import { rosterText } from './luma-roster'
import { looksSecret } from './luma-secrets'
import { withoutRestated } from './luma-restated'
import { aloneOnly, claimsNoted, daysNamed, saidAlone, todayText } from './luma-words'

/** A Thursday. */
const NOW = new Date(2026, 11, 24, 22, 0)

describe('what a Bot is mainly for', () => {
  it('is one whose SOUL.md says so in the owner’s words', () => {
    const soul = dutySoul('财务', '管账：预算、报销')
    expect(dutyOf(soul)).toBe('管账：预算、报销')
    expect(['主要管', '不做什么', '说话方式', '什么时候醒'].every((name) => soul.includes(`## ${name}`))).toBe(true)
    expect(dutyOf("# 1\n\nI'm 1, an assistant bot.\n\n## How I work\n\n- x\n")).toBeNull()
    expect(dutyOf('# 2\n\nDescribe 2 here: what it is for, how it talks, and what it must never do.\n')).toBeNull()
  })

  it('gets, changes and loses its duty with everything else kept', () => {
    const plain = "# 1\n\nI'm 1.\n\n## How I work\n\n- 先看文件\n"
    const given = withDuty(plain, '1', '只管 行程')
    expect(dutyOf(given)).toBe('只管 行程')
    expect(given).toContain('先看文件')
    const changed = withDuty(given, '1', '管出行')
    expect([dutyOf(changed), changed.match(/## 主要管/g)?.length, changed.includes('## 不做什么')]).toEqual(['管出行', 1, true])
    expect(dutyOf(withDuty(changed, '1', ''))).toBeNull()
    // Under the old heading it reads the same, and is written under the new one.
    const old = changed.replace('## 主要管', '## 只管一件事')
    expect([dutyOf(old), withDuty(old, '1', '管出行和订票').includes('只管一件事')]).toEqual(['管出行', false])
    expect(withDuty('# 2\n\nDescribe 2 here: what it is for, how it talks, and what it must never do.\n', '2', '管账')).not.toContain('Describe')
  })

  it('tells a chat who the others are, and a Bot without a duty never to push work away', () => {
    const bots = [{ id: 'a', name: '财务', duty: '管账' }, { id: 'b', name: '1', duty: null }]
    expect(rosterText(bots, 'a')).toContain('你主要管：管账。主人找你做别的，也照做。\n同伴：1（没限定职责）')
    expect(rosterText(bots, 'a')).toContain("orca luma bot edit --bot '财务'")
    expect(rosterText(bots, 'b')).toContain('什么都能做')
  })

  it('points to another Bot with a last line that never shows as text', () => {
    expect(readReferMarks('大概是个循环。\n这是『程序员』的活，我帮不了你。\n[[转给:程序员]]')).toEqual({ text: '大概是个循环。\n这是『程序员』的活，我帮不了你。', to: ['程序员'], make: null, open: [] })
    expect(readReferMarks('在，你说。\n[[转给:运维]]').to).toEqual([])
    expect(readReferMarks('要不要建一个？\n[[新建：厨师]]').make).toBe('厨师')
    expect(readReferMarks('这是『程序员』的活。\n[[转给:程')).toMatchObject({ text: '这是『程序员』的活。', to: [] })
    expect(readReferMarks('数组写成 [1, 2]').text).toBe('数组写成 [1, 2]')
  })
})

describe('the owner’s words', () => {
  it('names days as they are spoken of', () => {
    expect(todayText(NOW)).toBe('2026-12-24（周四）')
    expect(daysNamed('我下周三去京都', NOW)).toEqual([['下周三', '2026-12-30']])
    expect(daysNamed('上周三打车，后天回', NOW)).toEqual([['后天', '2026-12-26'], ['上周三', '2026-12-16']])
    expect(daysNamed('下个月预算', NOW)).toEqual([['下个月', '2027-01']])
    expect(factFrom('我下周三去京都', NOW)).toBe('主人说：我下周三去京都（下周三＝2026-12-30）')
  })

  it('knows what was said for one Bot alone', () => {
    expect(['这事只跟你说，我想辞职', '我想辞职，别告诉别人', '就告诉你一个', '你知道就行'].map(saidAlone)).toEqual([true, true, true, true])
    expect(['你跟财务说一声', '只跟客户吃饭', '告诉我预算'].map(saidAlone)).toEqual([false, false, false])
    expect([aloneOnly('这个别告诉别人'), aloneOnly('这事只跟你说，我下个月想辞职去开店')]).toEqual([true, false])
  })

  it('tells a claim from a question or a refusal', () => {
    expect(['记下了，下周三去京都', '好，已经记好了。', '都帮你记上了'].map(claimsNoted)).toEqual([true, true, true])
    expect(['要不要我帮你记下？', '密码我不能记', '还没记下来'].map(claimsNoted)).toEqual([false, false, false])
  })

  it('knows a password from talk about one', () => {
    expect(['我的邮箱密码是 abc12345', 'api key: sk-aaaaaaaaaaaaaaaaaaaaaaaa'].map(looksSecret)).toEqual([true, true])
    expect(['密码忘了怎么办', '预算 3000 元', '2026-12-30 去京都'].map(looksSecret)).toEqual([false, false, false])
  })
})

const note = (botName: string, text: string, at = 1): Note => ({ botId: botName, botName, text, at, timed: true })
const NOTES = [
  note('财务', '2026年12月预算 3000 元'), note('财务', '主人喜欢发票按月放'), note('行程', '2026-12-30 去京都，住两晚'),
  note('厨房', '两个人吃，不吃辣'), note('厨房', '家里没有烤箱')
]
const find = (text: string): string[] => related(NOTES, text, NOW, 5).map((entry) => entry.text)

describe('finding what other Bots remember', () => {
  it('takes only the lines about it', () => {
    expect(find('我这个月预算多少来着')).toEqual(['2026年12月预算 3000 元'])
    expect(find('我下周三去哪')).toEqual(['2026-12-30 去京都，住两晚'])
    expect(find('我这趟京都钱够不够').toSorted()).toEqual(['2026-12-30 去京都，住两晚', '2026年12月预算 3000 元'])
    expect(find('我哪几天不在家')).toEqual(['2026-12-30 去京都，住两晚'])
    expect(find('去 出差')).toEqual(['2026-12-30 去京都，住两晚'])
    expect(['在吗', '你好', '今天几号', '谢谢你', '帮我写首诗'].flatMap(find)).toEqual([])
  })

  it('says which of two is true now', () => {
    const lines = noteLines([note('行程', '本月（2026年12月）预算 2000 元', 1_000), note('财务', '2026年12月预算 3000 元', 2_000), note('行程', '2026-12-30 去京都', 3_000)], '行程')
    expect(lines[1]).toMatch(/财务.*3000 元（最新，以这条为准）$/)
    expect(lines[2]).toMatch(/你自己.*2000 元（旧的，已作废）$/)
    expect(lines[0]).toMatch(/京都$/)
  })

  it('keeps Bots out of each other’s files, but not out of their own or the work kept there', () => {
    const profile = 'C:\\L\\profile'
    const at = join(profile, 'bots', 'a')
    const reads = (text: string, cwd = at): boolean => readsOthersMemory([text], cwd, profile)
    expect([reads('Get-Content ..\\b\\MEMORY.md'), reads(join(profile, 'bots', 'b', 'memory', 'x.md')), reads('ls ..'), reads(`Get-ChildItem '${join(profile, 'bots')}' -Recurse`), reads(join(profile, 'luma', 'private.json'))]).toEqual([true, true, true, true, true])
    expect([reads('Get-Content MEMORY.md'), reads('memory/x.md'), reads("orca luma recall '预算'"), reads(join(profile, 'bots', 'b', '报告.md'), 'C:\\work'), reads('git diff ../..')]).toEqual([false, false, false, false, false])
  })
})

describe('what the owner is not asked about', () => {
  it('is one plain command of Luma’s own, and nothing joined to it', () => {
    const own = (script: string): boolean => isOwnCommand(script, { powershell: true })
    expect(["orca luma recall '预算 花费; 京都'", "orca luma connect 'Gmail'", "orca bot memory forget --fact '2026-12-24 预算 3000 元'", "orca luma start --title '写诗' --task '第一行\n第二行' --file 'C:\\a b\\c.md'", "orca luma add J3 --text '改' --replaces all"].map(own)).toEqual([true, true, true, true, true])
    expect(["orca luma recall '预算'; del a.txt", "orca luma connect 'Gmail'; del a.txt", "orca luma recall $(del a)", 'orca luma recall "$(del a)"', "orca luma deliver --file 'a' --replaces 'b'", "orca luma undo J3", "orca gmail send --to x", "orca luma recall 'a'\ndel b", 'notorca luma jobs'].map(own)).toEqual([false, false, false, false, false, false, false, false, false])
    expect([own("orca automations create --bot 记事 --name '喝水' --once --by '2026-12-24T23:30:30+09:00' --prompt '喝水'"), own("orca automations create --bot 记事 --name '喝水' --trigger daily --time 08:00 --prompt '每天'"), own("orca automations edit 2f9e --time 09:00"), own("orca automations create --bot 记事 --name '喝水' --trigger daily --precheck 'node a.js' --prompt '每天'"), own("orca automations create --name a --trigger daily --repo x --prompt b"), own("orca automations remove 2f9e")]).toEqual([true, true, true, false, false, false])
    expect([own("orca luma add J1 --text '改'; Write-Output '---'\norca luma jobs"), own("orca luma jobs; Write-Output $(del a)"), own("orca luma jobs; Write-Output 'a' > b.txt"), own("orca luma jobs | del")]).toEqual([true, false, false, false])
    expect([own('orca luma bot --help'), own('orca luma jobs --all'), own('orca luma jobs; del x')]).toEqual([true, true, false])
    expect([isOwnCommand("orca luma recall 'a & del b'"), isOwnCommand("orca luma recall '预算'")]).toEqual([false, true])
  })
})

describe('what the owner told 全能王, asked of a Bot made later', () => {
  let root = ''
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'luma-later-'))
    process.env.ORCA_USER_DATA_PATH = root
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('is found, and what was for 全能王 alone is not', async () => {
    const [helper, ledger] = [{ id: 'later-h', name: '全能王', folder: 'later-h' }, { id: 'later-z', name: '账本', folder: 'later-z' }] as unknown as [Bot, Bot]
    for (const bot of [helper, ledger]) {
      mkdirSync(botHomeFolder(bot), { recursive: true })
    }
    const alone = addFactFrom('# Memory\n\n- 2026-12-24 每月预算 3000 元\n', '每月偷偷存 800 元', '2026-12-24', ALONE_LABEL)
    writeFileSync(join(botHomeFolder(helper), 'MEMORY.md'), alone)
    const runtime = { bots: { list: () => [helper, ledger], memory: { history: () => Promise.resolve([]) } } } as unknown as OrcaRuntimeService
    const chat = { sessionId: 'later-z-1', botId: ledger.id }
    expect((await recall(runtime, chat, '每月 预算')).join('\n')).toMatch(/全能王.*每月预算 3000 元/)
    const beside = (await besideWords(runtime, chat, '我每月预算多少', NOW))?.text ?? ''
    expect(beside).toContain('每月预算 3000 元')
    expect(beside).not.toContain('800')
    expect((await recall(runtime, chat, '每月 偷偷 存 800')).join('\n')).not.toContain('800')
  })
})

describe('memory after a turn', () => {
  it('lets a line be changed in place, and still gets back one that was only lost', () => {
    const old = '# Memory\n\n- 2026-12-20 12 月预算 2000 元\n- 2026-12-01 叫主人老张\n'
    expect(withoutRestated(old, '# Memory\n\n- 2026-12-24 12 月预算改成 3000 元\n- 2026-12-01 叫主人老张\n')).not.toContain('2000')
    expect(withoutRestated(old, '# Memory\n\n- 2026-12-24 12 月预算改成 3000 元\n')).toContain('叫主人老张')
    expect(withoutRestated(old, '# Memory\n')).toBe(old)
  })

  const before = '# Memory\n\nOne line per fact, newest first.\n'
  const turn = { said: '我下周三去京都', reply: '记下了。', before, topicsChanged: false, last: [] }

  it('writes what the Bot only claimed to have written', () => {
    const fix = putRight(before, turn, NOW)
    expect(fix.text).toContain('- 2026-12-24 主人说：我下周三去京都（下周三＝2026-12-30）')
    expect(putRight(before, { ...turn, reply: '好的，路上小心。' }, NOW).text).toBe(before)
    const written = `${before}\n- 2026-12-24 2026-12-30 去京都\n`
    expect(putRight(written, turn, NOW)).toMatchObject({ text: written, added: ['2026-12-30 去京都'], failed: null })
  })

  it('keeps a change the owner made even when the Bot only points to another one', () => {
    const had = `${before}\n- 2026-12-24 本月预算 3000 元，已花 800 元\n`
    const said = (text: string, reply: string) => putRight(had, { ...turn, before: had, said: text, reply }, NOW).added
    expect(said('预算改成 2600 吧', '改账归「财务」管。\n[[转给:财务]]')).toEqual(['主人说：预算改成 2600 吧'])
    expect(said('算了还是按原来的', '好，按原来的 3000。改账归「财务」管。\n[[转给:财务]]')).toEqual(['主人说：算了还是按原来的（就是：好，按原来的 3000）'])
    expect(said('预算改成 2600 吧', '这归『财务』管，去找它说就行。')).toEqual(['主人说：预算改成 2600 吧'])
    expect(said('预算改成 2600 吧', '这是『财务』的活，去找它说就行。')).toEqual(['主人说：预算改成 2600 吧'])
    expect(said('帮我把这段代码改成 Python', '这归「程序员」管。')).toEqual([])
    expect(said('预算能改成 2600 吗', '这归「财务」管。\n[[转给:财务]]')).toEqual([])
  })

  it('takes 「记下了」 for a duty just changed, not for a line left out', () => {
    // luma-remember.ts passes topicsChanged when SOUL.md was saved meanwhile.
    expect(putRight(before, { ...turn, said: '以后你也帮我做表格', topicsChanged: true }, NOW)).toMatchObject({ text: before, added: [], failed: null })
  })

  it('keeps nothing here of what was passed on to the Bot that keeps it, and claims nothing for it', () => {
    const passed = ['午饭 28 元，记一笔']
    const own = { ...turn, said: '午饭 28，另外我下周三去京都', reply: '已经记好了。', passed }
    expect(putRight(before, own, NOW)).toMatchObject({ text: before, added: [], failed: null })
    const twice = `${before}\n- 2026-12-24 午饭 28 元\n- 2026-12-24 2026-12-30 去京都\n`
    const fix = putRight(twice, own, NOW)
    expect(fix.added).toEqual(['2026-12-30 去京都'])
    expect(fix.text).not.toContain('午饭')
  })

  it('knows a copy of another Bot’s line from what the owner said here, and leaves it in place', () => {
    const file = `${before}\n- 2026-12-24 2027年1月1日去杭州见客户\n`
    const others = ['2027年1月1日（下周五）去杭州见客户']
    expect(putRight(file, { ...turn, said: '我哪几天不在家', reply: '两趟。', others }, NOW)).toMatchObject({ text: file, added: [], copied: ['2027年1月1日去杭州见客户'] })
    expect(putRight(file, { ...turn, said: '我元旦去杭州见客户', others }, NOW)).toMatchObject({ copied: [], added: ['2027年1月1日去杭州见客户'] })
  })

  it('says so when there is nothing to write, and never writes a password', () => {
    expect(putRight(before, { ...turn, said: '好' }, NOW).failed).toContain('记忆保存失败')
    const secret = putRight(`${before}\n- 2026-12-24 邮箱密码是 hunter2abc\n`, { ...turn, said: '邮箱密码是 hunter2abc' }, NOW)
    expect(secret.text).not.toContain('hunter2')
    expect(secret).toMatchObject({ secrets: 1, failed: expect.stringContaining('未保存到记忆') })
  })

  it('knows what was for this Bot alone, now or just before', () => {
    const old = `${before}\n- 2026-12-24 主人想辞职\n`
    expect(putRight(old, { ...turn, said: '只跟你说，我想辞职' }, NOW).added).toEqual(['主人想辞职'])
    expect(putRight(old, { ...turn, said: '这个别告诉别人', reply: '记住了，不说。', before: old, last: ['主人想辞职'] }, NOW)).toMatchObject({ text: old, added: ['主人想辞职'], failed: null })
  })

  it('takes the owner’s own matters back out of SOUL.md, never its duties', () => {
    const soul = dutySoul('财务', '管账')
    const now = `${soul}\n- 主人喜欢被叫老张\n- 每月 5 号前提醒对账\n- 2026-12-30 去京都\n`
    expect(personalIn(soul, now)).toEqual({ soul: `${soul}\n- 每月 5 号前提醒对账\n`, facts: ['主人喜欢被叫老张', '2026-12-30 去京都'] })
    expect(personalIn(soul, withDuty(soul, '财务', '管预算和报销')).facts).toEqual([])
  })
})

describe('the old notebook', () => {
  let root = ''
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'luma-move-'))
    process.env.ORCA_USER_DATA_PATH = root
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('goes to whoever wrote each line, once, with its date and source, and stays as it was', async () => {
    const bots = [{ id: 'a', createdAt: 1, folder: 'a' }, { id: 'b', createdAt: 2, folder: 'b' }] as unknown as Bot[]
    expect([homeOfLine({ id: '1', text: 'x', at: 0, source: { botId: 'b' } }, bots), homeOfLine({ id: '1', text: 'x', at: 0, source: { botId: 'gone' } }, bots)]).toEqual(['b', 'a'])
    const folder = join(root, 'luma')
    mkdirSync(folder)
    const at = new Date(2026, 11, 20, 9).getTime()
    const lines = [
      { id: 'N1', text: '预算 3000', at, onlyBotId: null, source: { botId: 'b' } },
      { id: 'N2', text: '叫我老张', at, onlyBotId: null, source: { botId: null } },
      { id: 'N3', text: '报销.csv', path: 'C:\\x\\报销.csv', at, onlyBotId: 'b', source: { botId: 'b' } }
    ]
    writeFileSync(join(folder, 'notebook.json'), JSON.stringify({ lines }))
    const memory = createBotMemoryRecord(localBotHomeFilesystem)
    const { botHomeFolder } = await import('../bots/bot-home')
    bots.forEach((bot) => {
      mkdirSync(botHomeFolder(bot), { recursive: true })
      writeFileSync(join(botHomeFolder(bot), 'MEMORY.md'), '# Memory\n\n- 2026-12-01 原来的\n')
    })
    const runtime = { bots: { list: () => bots, memory } } as unknown as OrcaRuntimeService
    expect(await moveNotebook(runtime, folder)).toEqual({ moved: 3, left: 0 })
    expect(await moveNotebook(runtime, folder)).toEqual({ moved: 0, left: 0 })
    const text = (index: number): string => readFileSync(join(botHomeFolder(bots[index]!), 'MEMORY.md'), 'utf8')
    expect(text(1).match(/预算 3000/g)).toHaveLength(1)
    expect(text(1)).toContain('- 2026-12-20 预算 3000 · from: 小本子')
    expect(text(1)).toContain('- 2026-12-20 报销.csv（C:\\x\\报销.csv） · from: 只跟我说')
    expect(text(0)).toContain('叫我老张')
    expect(text(0) + text(1)).toContain('原来的')
    expect(JSON.parse(readFileSync(join(folder, 'notebook.json'), 'utf8')).lines).toHaveLength(3)
    expect(readdirSync(folder).filter((name) => name.startsWith('notebook-搬家前'))).toHaveLength(1)
  })
})
