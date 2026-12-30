import { expect, it } from 'vitest'
import type { LumaExchange } from '../../../../shared/luma/views'
import type { LumaRow } from './chat-rows'
import { onlySaysItAsks, placeExchanges } from './exchange-places'

const row = (kind: 'me' | 'bot', at: number, text: string): LumaRow =>
  ({ kind, key: `${at}`, at, text, images: [], files: [], wrote: [] }) as never
const asked: LumaExchange = {
  id: 'q1', botId: 'b', who: '全能王', question: '还有多少钱？', at: 15, answer: '3000', answeredAt: 30, state: 'answered'
}
const shown = (rows: readonly LumaRow[]): string => rows.map((entry) => (entry.kind === 'exchange' ? '[问]' : 'text' in entry ? entry.text : '')).join('|')

it('puts the line where it was asked, in place of the words that only say so', () => {
  const chat = [row('me', 10, '问一下全能王'), row('bot', 20, '好，我问一下全能王。'), row('bot', 40, '还有 3000。'), row('me', 50, '谢谢')]
  expect(shown(placeExchanges(chat, [asked], false))).toBe('问一下全能王|[问]|还有 3000。|谢谢')
  expect(shown(placeExchanges(chat, [{ ...asked, at: 5 }], true))).toBe(shown(chat))
  expect(placeExchanges([], [asked], false)).toEqual([])
})

it('never drops words that say anything more', () => {
  for (const text of ['问过全能王了，没有记录。', '我问一下全能王。你上次说预算是 3000，先按这个算。', '我记得是 3000，要不要问全能王？']) {
    expect(onlySaysItAsks(text, '全能王')).toBe(false)
  }
  const chat = [row('me', 10, '还有多少'), row('bot', 35, '我问一下全能王。')]
  expect(shown(placeExchanges(chat, [asked], false))).toBe('还有多少|[问]|我问一下全能王。')
})

const asking = (at: number, text: string): LumaRow => ({ ...row('bot', at, text), asks: true }) as never

it('shows only the line while it asks, and the words when no question went out after all', () => {
  const chat = [row('me', 10, '问一下全能王'), asking(20, '好，我去问一下。')]
  // Before the question is listed, and while the words still arrive.
  expect(shown(placeExchanges(chat, [], false, true))).toBe('问一下全能王')
  for (const part of ['好', '好，我', '我先去问']) {
    expect(shown(placeExchanges([chat[0]!, asking(20, part)], [], false, true))).toBe('问一下全能王')
  }
  expect(shown(placeExchanges(chat, [asked], false))).toBe('问一下全能王|[问]')
  expect(shown(placeExchanges(chat, [], false))).toBe('问一下全能王|好，我去问一下。')
  for (const tail of ['另外我问一下全能王。', '我顺便问一下全能王明天吃什么。']) {
    const more = asking(20, `「早上好」是 Good morning。\n\n${tail}`)
    expect(shown(placeExchanges([chat[0]!, more], [asked], false))).toBe('问一下全能王|[问]|「早上好」是 Good morning。')
    expect(shown(placeExchanges([chat[0]!, more], [], false))).toContain(tail)
  }
})
