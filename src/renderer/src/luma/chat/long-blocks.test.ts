import { expect, it } from 'vitest'
import { codeLines, cutLongTables, fenced, proseOf } from './long-blocks'

const table = (rows: number): string =>
  ['| 茶 | 水温 |', '| --- | :-: |', ...Array.from({ length: rows }, (_, at) => `| 第 ${at + 1} 种 | 80 |`)].join('\n')

it('leaves an answer whole while its tables are short', () => {
  const text = `三种茶：\n\n${table(3)}\n\n就这些。`
  expect(cutLongTables(text)).toEqual([{ text }])
})

it('takes a long table out of the words around it, named by the heading above', () => {
  const text = `先看表。\n\n## 怎么**泡**\n\n${table(12)}\n\n别用开水。`
  expect(cutLongTables(text)).toEqual([
    { text: '先看表。\n\n## 怎么**泡**' },
    { text: table(12), table: { rows: 12, title: '怎么泡' } },
    { text: '别用开水。' }
  ])
  expect(cutLongTables(table(9))).toEqual([{ text: table(9), table: { rows: 9, title: '表格' } }])
})

it('does not take code that looks like a table for one', () => {
  const text = `\`\`\`md\n${table(12)}\n\`\`\``
  expect(cutLongTables(text)).toEqual([{ text }])
})

it('knows the words of an answer from its code and tables', () => {
  expect(proseOf(`先说。\n\n\`\`\`python\n${'print(1)\n'.repeat(80)}\`\`\`\n\n${table(12)}\n\n再说。`).replace(/\n+/g, '')).toBe('先说。再说。')
  expect(proseOf('```js\nstill coming')).toBe('')
})

it('counts lines as they show and fences code that has fences', () => {
  expect(codeLines('a\nb\n')).toBe(2)
  expect(fenced('a\n```\nb\n', 'md')).toBe('````md\na\n```\nb\n````')
})
