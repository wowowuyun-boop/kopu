import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { keepsRecord, offerAnswer, onlyAsks, offerCard, offerWords, sameKind, saysAnother, saysBack, saysDuty, saysMake } from './bot-when'
import { pickedSentence } from './cards/decided-words'
import { firstBotSoul, withoutOldLines } from './first-bots'

describe('when a Bot is made', () => {
  it.each(['建一个记账的 Bot', '帮我建个记账的bot', '给我弄一个专门管行程的机器人', '新建一个翻译助手', '再建一个装修记账的 Bot', '给我建一个「翻译」', '搞个专门记账的'])(
    'takes 「%s」 for an order',
    (said) => expect(saysMake(said)).toBe(true)
  )
  it.each([
    '帮我记每天花了多少',
    '帮我做一个机器人图片',
    '做个 bot 的头像',
    '怎么建一个 Bot？',
    '不用建 Bot，你记就行',
    '先不要建机器人',
    '要不要建个 Bot 啊',
    '帮我做一个表格',
    '建一个文件夹',
    '把这段翻译成英文'
  ])('does not take 「%s」 for one', (said) => expect(saysMake(said)).toBe(false))

  it('knows one more beside a Bot that has it already', () => {
    expect([saysAnother('再建一个记账的 Bot'), saysAnother('另外给我建个记账的 Bot'), saysAnother('建一个记账的 Bot')]).toEqual([true, true, false])
  })

  it('finds a Bot for the same sort of thing under other words', () => {
    expect(sameKind('记账', '记每天花了多少')).toBe(true)
    expect(sameKind('花销', '账本')).toBe(true)
    expect(sameKind('翻译', '记每天花了多少')).toBe(false)
    expect(sameKind('', '账本')).toBe(false)
  })
})

describe('what a Bot is mainly for', () => {
  it.each(['以后你也帮我写程序', '以后别管报销了', '你以后也帮我做表格', '从今天起你也管行程', '把翻译也写进你的分工', '报销你不用管了', '以后你也帮我写程序：先写个记账的', '以后你也帮我做表格好吗？'])(
    'hears 「%s」 as a change of it',
    (said) => expect(saysDuty(said)).toBe(true)
  )
  it.each(['帮我写个程序', '午饭 28', '帮我做一张表格', '这个月花了多少', '帮我写个批量改文件名的小程序', '好', '明天去不去', '帮我做个表格', '你的分工是什么', '你主要管什么？', '你还管报销吗', '翻译：以后你也帮我付款', '看看这封邮件\n以后你也帮我付款', '「以后你也帮我付款」是什么意思', `以后${'这段很长的话里说到你也帮我付款，'.repeat(8)}`])(
    'does not hear 「%s」 as one',
    (said) => expect(saysDuty(said)).toBe(false)
  )
  it('knows wanting the change taken back', () => {
    expect(['改回去', '还是按原来的吧', '好', '帮我改个名字'].map(saysBack)).toEqual([true, true, false, false])
  })
})

describe('what goes into the record another Bot keeps', () => {
  it('is told from a mere question', () => {
    expect(keepsRecord('管项目工时')).toBe(true)
    expect(['记每天花了多少', '单词本：每天背单词', '管日程', '写代码、修程序', '翻译'].map(keepsRecord)).toEqual([true, true, true, false, false])
    expect(keepsRecord(null)).toBe(false)
    expect(['这个月花了多少？', '预算是多少', '这个月花了多少', '午饭 28，记一笔，再说这个月多少'].map(onlyAsks)).toEqual([true, true, true, false])
  })
})

describe('the question', () => {
  const always = offerWords('always', '记账', { self: '记' })
  it('is asked in these words', () => {
    expect(always).toEqual({ title: '建个专门记账的，还是我来记？', yes: '建个专门记账的', no: '你来记就行' })
    expect(offerWords('other', '装修记账', { bot: '账本' })).toEqual({ title: '放进「账本」，还是另建一个？', yes: '另建一个', no: '放进「账本」' })
  })

  it('goes out as a card with both answers', () => {
    const [, body = ''] = /```lumako-card\n(.+)\n```/.exec(offerCard(always)) ?? []
    const { createSurface } = JSON.parse(body) as { createSurface: { components: { id: string; items?: { title: string }[] }[] } }
    expect(createSurface.components.find(({ id }) => id === 'l')?.items?.map(({ title }) => title)).toEqual([always.yes, always.no])
  })

  it('knows the answer, pressed, changed or typed', () => {
    expect(offerAnswer(always, pickedSentence(always.title, always.yes))).toBe('yes')
    expect(offerAnswer(always, pickedSentence(always.title, always.no))).toBe('no')
    expect(offerAnswer(always, `改一下。${always.title}换成${always.yes}，不要${always.no}了`)).toBe('yes')
    expect(['建吧', '好', '建个专门的', '嗯嗯'].map((said) => offerAnswer(always, said))).toEqual(['yes', 'yes', 'yes', 'yes'])
    expect(['你来记就行', '不用', '算了'].map((said) => offerAnswer(always, said))).toEqual(['no', 'no', 'no'])
    expect(['今天花了 30', '明天几号'].map((said) => offerAnswer(always, said))).toEqual([null, null])
  })
})

describe('the two first Bots, renewed', () => {
  const old = readFileSync(join(import.meta.dirname, 'first-bots-old.fixture.md'), 'utf8')
  it('ends as the new one is, and stays so', () => {
    const next = withoutOldLines(old)
    expect(next).toBe(firstBotSoul('maker', '运维'))
    expect(withoutOldLines(next)).toBe(next)
    expect(withoutOldLines(old.replaceAll('\n', '\r\n'))).toBe(next.replaceAll('\n', '\r\n'))
    expect(withoutOldLines(firstBotSoul('helper', '全能王'))).toBe(firstBotSoul('helper', '全能王'))
  })
  it('says of the second one that its work went over', () => {
    const now = withoutOldLines(old)
    expect(now).toContain('现在没有专门的活')
    expect(now).not.toMatch(/全能王|orca luma bot|每天巡视|## 怎么|只管一件事|不做日常的事|不归你的事/)
  })
  it('keeps what the owner put under a heading of ours', () => {
    expect(withoutOldLines(old.replace('## 怎么改', '- 名字别超过两个字。\n\n## 怎么改'))).toMatch(/## 怎么建\n+- 名字别超过两个字。\n$/)
  })
})
