// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { LumaCard } from '../../../../../shared/luma/cards/card-format'
import type { LumaCardChange, LumaChatCards } from '../../../../../shared/luma/views'
import { unreadOf } from '../../bots/bot-seen'
import { LumaPlaceContext } from '../../open/place-context'
import { AskCard, askOptions } from './AskCard'
import { placeDecided, sentAndBegun, shareOf } from './card-rules'
import { isOlder, pickOnCard } from './card-store'
import { LumaCardsContext, type LumaCardsHere } from './cards-context'
import { LumaCardView } from './LumaCardView'

vi.mock('../../open/open-actions', () => ({ fileThere: async (path: string) => !path.includes('没有'), openLumaFile: vi.fn(), openLumaWeb: vi.fn() }))
vi.mock('../LumaFileCard', () => ({ lumaFilePath: (path: string) => path }))
afterEach(cleanup)

const item = (id: string, title: string) => ({ id, title, note: '', trailing: '', lines: [] })
const choice: LumaCard = {
  title: '怎么整理？', subtitle: '', status: '', buttons: [],
  parts: [{ is: 'choices', many: false, on: ['a'], items: [item('a', '按月份'), item('b', '<img src=x onerror=alert(1)>')] }]
}
const show = (card: LumaCard, marks: LumaChatCards | null, pick: LumaCardsHere['pick'] = async () => true) =>
  render(
    <LumaPlaceContext value={{ home: 'h', hostId: 'local' }}>
      <LumaCardsContext value={{ marks, pick, tick: async () => true, begun: () => true }}>
        <LumaCardView card={card} id="m:0" folder={null} />
      </LumaCardsContext>
    </LumaPlaceContext>
  )
const none: LumaChatCards = { cards: {}, decided: [] }
const press = (name: string): Promise<void> => act(async () => void fireEvent.click(screen.getByRole('button', { name })))

it('sends what was picked, once however often it is pressed, and shows its words as words', async () => {
  const pick = vi.fn(() => new Promise<boolean>(() => {}))
  const { container } = show(choice, none, pick)
  expect(container.querySelector('img')).toBeNull()
  await act(async () => void fireEvent.keyDown(screen.getByRole('radio', { name: '按月份' }), { key: 'ArrowDown' }))
  await press('确定')
  fireEvent.click(screen.getByRole('button', { name: '确定' }))
  expect(pick).toHaveBeenCalledTimes(1)
  expect(pick).toHaveBeenCalledWith('m:0', 0, expect.objectContaining({ words: '怎么整理？<img src=x onerror=alert(1)>', ids: ['b'] }))
})

it('can’t be pressed before it is known what was pressed, nor again once it was', async () => {
  show(choice, null)
  expect(screen.getByRole('button', { name: '确定' })).toHaveProperty('disabled', true)
  cleanup()
  const picked = { said: '按月份', words: '怎么整理？按月份', ids: ['a'], at: 1, late: false, sent: true, before: null }
  const pick = vi.fn(async () => true)
  const { container } = show(choice, { ...none, cards: { 'm:0': { rev: 1, picked, ticks: {} } } }, pick)
  expect(container.querySelector('.lm-card')?.hasAttribute('data-folded')).toBe(true)
  expect(container.querySelector('.lm-fold')?.hasAttribute('inert')).toBe(true)
  await press('编辑')
  expect(container.textContent).toContain('已按「按月份」执行')
  await act(async () => void fireEvent.click(screen.getAllByRole('radio')[1]!))
  await press('确定')
  expect(pick).toHaveBeenCalledWith('m:0', 1, expect.objectContaining({ late: true, words: expect.stringMatching(/^改一下。.*不要按月份了$/) }))
})

it('shows a button for a file only when the file is there, and none for a program', async () => {
  const button = (label: string, target: string) => ({ does: 'file' as const, label, main: false, target })
  await act(async () => void show({ ...choice, parts: [], buttons: [button('表', 'C:\\a.csv'), button('空', 'C:\\没有.csv'), button('装', 'C:\\a.exe')] }, none))
  expect(screen.getAllByRole('button').map(({ textContent }) => textContent)).toEqual(['表'])
})

it('sends once: a second press while one is going, or after one was taken, sends nothing', async () => {
  const taken = new Set<number>()
  const change = async (next: LumaCardChange): Promise<boolean> =>
    next.do !== 'pick' || (!taken.has(next.rev) && Boolean(taken.add(next.rev)))
  const send = vi.fn(async () => true)
  const picked = { said: '一', words: '一', ids: [], at: 1, late: false }
  const go = () => pickOnCard({ sessionId: 's', card: 'c', rev: 0 }, picked, send, change)
  expect(await Promise.all([go(), go()])).toEqual([true, false])
  expect(await go()).toBe(false)
  expect(send).toHaveBeenCalledTimes(1)
})

it('asks in the software’s own card, and says when there is more to pick than yes and no', async () => {
  const options = [{ id: 'y', label: 'Allow', intent: 'allow_once' as const }, { id: 'n', label: 'Reject', intent: 'reject_once' as const }]
  expect(askOptions(options, false).more).toBe(false)
  expect(askOptions([...options, { id: 'z', label: 'Always', intent: 'allow_always' as const }], false).more).toBe(true)
  const onChoose = vi.fn()
  const words = { ask: '要删除「a.txt」，可以吗？', why: null, detail: 'Remove-Item a.txt', careful: true, yes: '可以', no: '先不要' }
  const { container } = render(<AskCard options={options} words={words} busy={false} line={null} good onChoose={onChoose} />)
  expect(container.querySelector('[data-tone=ask]')).not.toBeNull()
  await press('查看详情')
  await press('可以')
  expect(onChoose).toHaveBeenCalledWith('y', '已允许删除「a.txt」', true)
  expect(screen.queryByText('编辑')).toBeNull()
})

it('keeps answered questions where they were asked, and knows what the Bot has begun on', () => {
  const me = (text: string, at: number) => ({ kind: 'me', key: `u${at}`, at, text, images: [], message: {} }) as never
  const bot = (text: string, at: number) => ({ kind: 'bot', key: `b${at}`, at, text }) as never
  const rows = [me('删掉', 1), bot('好', 5)]
  const placed = placeDecided(rows, [{ item: 'p', line: '你同意了', yes: true, at: 3 }], false, null)
  expect(placed.map(({ kind }) => kind)).toEqual(['me', 'decided', 'bot'])
  expect(placeDecided(rows, [{ item: 'p', line: '你同意了', yes: true, at: 3 }], false, 'p')).toHaveLength(2)
  expect(sentAndBegun(rows, '删掉', false)).toEqual({ sent: true, begun: true })
  expect(sentAndBegun([me('删掉', 1)], '删掉', false)).toEqual({ sent: true, begun: false })
  expect(sentAndBegun(rows, '别的', true)).toEqual({ sent: false, begun: false })
  expect(isOlder(none, { cards: { c: { rev: 1, picked: null, ticks: {} } }, decided: [] })).toBe(true)
  expect(shareOf('预算 ¥1,900，用了 63%')).toBe(0.63)
  expect(shareOf('比上月多 12%')).toBeNull()
})

it('counts as unread only what a Bot said to the owner', () => {
  const fresh = [{ id: 'ink', key: 'k1' }, { id: 'translator', key: 'k2' }, { id: 'late', key: 'k3' }]
  expect([...unreadOf(fresh, { ink: 0, translator: 2 })]).toEqual([['k2', 2]])
})
