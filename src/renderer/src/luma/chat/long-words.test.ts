import { expect, it } from 'vitest'
import { isLongSaid, longTitle, restAt } from './long-words'

it('calls an answer long by its length, or sooner when it has headings', () => {
  expect(isLongSaid('好的，8:03 那班。')).toBe(false)
  expect(isLongSaid('字'.repeat(501))).toBe(true)
  expect(isLongSaid(`## 早上\n${'字'.repeat(210)}`)).toBe(true)
  expect(isLongSaid(`## 早上\n坐车`)).toBe(false)
  expect(isLongSaid(`写好了：\n\n\`\`\`python\n${'print(1)\n'.repeat(200)}\`\`\``)).toBe(false)
})

it('names it by its first heading, else by who said it', () => {
  expect(longTitle('先说结论。\n\n## **坐车**去京都\n字', '行程')).toBe('坐车去京都')
  expect(longTitle('没有标题', '行程')).toBe('行程的回答')
})

it('rests at the end, but at the first line of an answer taller than the window', () => {
  const box = { scrollHeight: 3_000, clientHeight: 700 }
  expect(restAt(box, null)).toBe(2_300)
  expect(restAt(box, { top: 2_600, height: 300 })).toBe(2_300)
  expect(restAt(box, { top: 1_200, height: 1_700 })).toBe(1_176)
  expect(restAt({ scrollHeight: 500, clientHeight: 700 }, null)).toBe(0)
})
