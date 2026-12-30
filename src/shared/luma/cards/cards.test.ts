import { describe, expect, it } from 'vitest'
import { readCard } from './card-format'
import { cardsAsWords, cardsInLine, splitCards } from './card-text'
import { decidedLine, pickedSentence } from './decided-words'

type Part = Record<string, unknown>
const surface = (parts: Part[], more: Part = {}): Part => ({
  createSurface: {
    fallbackText: '明天吃什么：汤面、盖饭',
    components: [{ id: 'root', component: 'Card', children: parts.map(({ id }) => id) }, ...parts],
    ...more
  }
})
const title = { id: 't', component: 'Title', text: '明天吃什么？' }
const pick = { id: 'l', component: 'List', mode: 'choices', selectionMode: 'single', items: [{ id: 'a', title: '汤面' }, { id: 'b', title: '盖饭' }] }
const buttons = (...items: Part[]): Part => ({ id: 'b', component: 'Buttons', items })
const read = (parts: Part[], more?: Part) => readCard(JSON.stringify(surface(parts, more)))
const good = JSON.stringify(surface([title, pick]))
const fenced = (json: string): string => `\`\`\`lumako-card\n${json}\n\`\`\``
const shownText = (text: string, live = false): string =>
  splitCards(text, live).parts.map((part) => (part.is === 'card' ? `<${part.card.title}>` : part.text)).join('|')

describe('reading a card', () => {
  it('takes the whole documented form, with its data by path and a single choice written as a list', () => {
    const card = readCard(
      JSON.stringify({
        version: '1.0',
        createSurface: {
          surfaceId: 'c1',
          catalogId: 'https://lumako.app/catalogs/cards/v2.json',
          fallbackText: 'x',
          components: [
            { id: 'root', component: 'Card', variant: 'surface', children: ['t', 'l'] },
            { id: 't', component: 'Title', text: { '@path': '/title' } },
            { ...pick, selectedPath: '/selected' }
          ],
          dataModel: { title: '怎么整理？', selected: ['b'] }
        }
      })
    )
    expect(card).toMatchObject({ title: '怎么整理？', parts: [{ is: 'choices', many: false, on: ['b'] }] })
  })

  it('is no card when anything in it is unknown, broken or left over', () => {
    expect(read([title, { id: 'x', component: 'Html', html: '<b>' }])).toBeNull()
    expect(read([title, { ...pick, color: 'red' }])).toBeNull()
    expect(read([title, { id: 'r', component: 'Row', label: { '@path': '/nowhere' } }])).toBeNull()
    expect(read([title, { id: 'r', component: 'Row', label: { '@path': '/__proto__' } }])).toBeNull()
    expect(read([title, pick], { components: [{ id: 'root', component: 'Card', children: ['t', 'gone'] }, title] })).toBeNull()
    expect(read([title, pick], { components: [{ id: 'root', component: 'Card', children: ['t'] }, title, pick] })).toBeNull()
    expect(read([title, pick], { catalogId: 'https://a2ui.org/basic' })).toBeNull()
    expect(read([pick])).toBeNull()
    expect(readCard(good.slice(0, -3))).toBeNull()
    expect(readCard('[]')).toBeNull()
    const say = { label: '好', emphasis: 'primary', action: { event: { name: 'say' } } }
    expect(read([title, buttons(say, { ...say, label: '行' })])).toBeNull()
  })

  it('never lets a Bot’s card pass for the software’s own question or failure', () => {
    for (const variant of ['approval', 'error']) {
      expect(read([title, pick], { components: [{ id: 'root', component: 'Card', variant, children: ['t', 'l'] }, title, pick] })).toBeNull()
    }
    expect(read([{ ...title, status: '等你决定' }, pick])).toBeNull()
    expect(read([{ ...title, text: '没做成' }, pick])).toBeNull()
    const card = read([title, buttons(
      { label: '可以，就这一次', action: { event: { name: 'say' } } },
      { label: '允许删除', action: { event: { name: 'say' } } },
      { label: '就这么定', action: { event: { name: 'say' } } }
    )])
    expect(card?.buttons.map(({ label }) => label)).toEqual(['就这么定'])
  })

  it('leaves out buttons with nothing real behind them', () => {
    const card = read([title, { id: 'r', component: 'Row', label: '好了' }, buttons(
      { label: '导出', action: { event: { name: 'exportPdf' } } },
      { label: '跑一下', action: { functionCall: { '@call': 'runCommand', args: { command: 'del' } } } },
      { label: '点我', action: { functionCall: { '@call': 'openUrl', args: { url: 'javascript:alert(1)' } } } },
      { label: '看网页', action: { functionCall: { '@call': 'openUrl', args: { url: 'https://example.com/a' } } } }
    )])
    expect(card?.buttons).toEqual([{ does: 'web', label: '看网页', main: false, target: 'https://example.com/a' }])
    // Its choice already has the software's own buttons.
    expect(read([title, pick, buttons({ label: '确定', action: { event: { name: 'say' } } })])?.buttons).toEqual([])
  })
})

describe('a card in a reply', () => {
  it('stands between the words before and after it', () => {
    expect(shownText(`挑一个。\n\n${fenced(good)}\n\n不急。`)).toBe('挑一个。|<明天吃什么？>|不急。')
    expect(shownText(`好。\n\`\`\`json\n${good}\n\`\`\``)).toBe('好。|<明天吃什么？>')
    expect(shownText(`好。\n${good}\n完了`)).toBe('好。|<明天吃什么？>|完了')
    expect(shownText(`\`\`\`lumako-card\n${good}\`\`\`\n完了`)).toBe('<明天吃什么？>|完了')
  })

  it('leaves other code alone', () => {
    for (const text of ['```json\n{"a":1}\n```', '```js\nconst a = {}\n```\n好', '用 `{}` 就行', '{ 随便 }']) {
      expect(splitCards(text).parts).toEqual([{ is: 'text', text }])
    }
  })

  it('turns to plain words when broken or cut off, with no braces', () => {
    const unknown = JSON.stringify(surface([title, { id: 'x', component: 'Html' }]))
    expect(shownText(fenced(unknown))).toBe('明天吃什么：汤面、盖饭')
    expect(shownText(`挑一个。\n\`\`\`lumako-card\n${good.slice(0, 200)}`)).toBe('挑一个。|明天吃什么：汤面、盖饭')
    const without = '```lumako-card\n{"createSurface":{"components":[{"id":"t","component":"Title","text":"周末"},{"items":[{"title":"周六","lines":["睡觉"'
    expect(shownText(without)).toContain('周末\n周六')
    for (let cut = 0; cut <= good.length; cut += 1) {
      expect(shownText(fenced(good.slice(0, cut)).slice(0, -4))).not.toMatch(/[{}]|createSurface/)
    }
  })

  it('never shows a piece of one while it arrives, whatever block it comes in', () => {
    for (const whole of [`挑一个。\n\n${fenced(good)}\n\n不急。`, `挑一个。\n\`\`\`json\n${good}\n\`\`\``, `挑一个。\n${good}`]) {
      let before = ''
      for (let cut = 1; cut <= whole.length; cut += 1) {
        const now = shownText(whole.slice(0, cut), true)
        expect(now).not.toMatch(/[{}`]|createSurface|lumako-card/)
        // What was shown stays: nothing jumps back.
        expect(now.startsWith(before.replace(/\s+$/, ''))).toBe(true)
        before = now
      }
      expect(before).toContain('<明天吃什么？>')
    }
    expect(splitCards(`好\n\`\`\`lumako-card\n${good.slice(0, 40)}`, true).arriving).toBe(true)
  })

  it('has words for lists, copies and other Bots', () => {
    expect(cardsAsWords(`挑一个。\n${fenced(good)}`)).toBe('挑一个。\n\n明天吃什么：汤面、盖饭')
    expect(cardsInLine(`挑一个。 lumako-card ${good}`.slice(0, 120))).toBe('挑一个。')
    expect(cardsInLine(`lumako-card ${good}`.slice(0, 60))).toMatch(/^明天吃什么/)
    expect(cardsInLine('普通的一句话')).toBe('普通的一句话')
  })
})

it('says a press and an answer in words that were on the card', () => {
  expect(pickedSentence('怎么整理？', '按月份')).toBe('怎么整理？按月份')
  expect(pickedSentence('周末计划', '就这么定')).toBe('周末计划：就这么定')
  expect(pickedSentence('怎么整理？', '按用途', '按月份')).toBe('改一下。怎么整理？换成按用途，不要按月份了')
  const words = { ask: '要删除「a.txt」，可以吗？', yes: '可以' }
  expect(decidedLine({ ask: '是否允许访问本机的「桌面」？', yes: '仅允许一次' }, 'yes')).toBe('已允许访问本机的「桌面」，仅限本次')
  expect(decidedLine(words, 'yes')).toBe('已允许删除「a.txt」')
  expect(decidedLine(words, 'no', '先备份')).toBe('已拒绝删除「a.txt」，备注：先备份')
  expect(decidedLine({ ask: '想看你电脑上的「桌面」，可以吗？', yes: '可以，就这一次' }, 'yes')).toBe('已允许看你电脑上的「桌面」，仅限本次')
})
