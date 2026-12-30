import { expect, it } from 'vitest'
import { dutyOf, dutySoul, introOf, purposeOf, withIntro } from './bot-duty'
import { firstBotSoul } from './first-bots'

it('says what each of the first two Bots is really for', () => {
  expect(purposeOf(firstBotSoul('helper', '全能王'))).toBe('什么都能问、什么都能做的那个。')
  expect(purposeOf(firstBotSoul('maker', '运维'))).toBe('以前管建 Bot、改 Bot、巡视，现在没有专门的活')
  expect(purposeOf(dutySoul('财务', '管账'))).toBe('管账')
  expect(purposeOf('# 小禾\n\nDescribe 小禾 here: what it is for, how it talks, and what it must never do.\n')).toBeNull()
  expect(purposeOf('# 空的\n')).toBeNull()
  expect(purposeOf("# 1\n\nI'm 1, an assistant bot in Orca that helps my owner get work done.\n\n## How I work\n")).toBeNull()
})

it('rewords the one that takes anything without holding it to one thing, and leaves its rules alone', () => {
  const soul = firstBotSoul('helper', '全能王')
  const next = withIntro(soul, '家里的事\n都找它')
  expect(introOf(next)).toBe('家里的事 都找它')
  expect(dutyOf(next)).toBeNull()
  expect(next.slice(next.indexOf('## 怎么做事'))).toBe(soul.slice(soul.indexOf('## 怎么做事')))
  expect(withIntro(soul, '  ')).toBe(soul)
})
