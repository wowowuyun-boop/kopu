import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import type { LumaChatCards } from '../../shared/luma/views'
import { changeCards } from './luma-cards'
import { lineInsteadOfMail } from './luma-last-said'
import { createLumaStore } from './luma-store'

type State = { chats: Record<string, LumaChatCards> }
const picked = (said: string) => ({ said, words: `怎么整理？${said}`, ids: ['a'], at: 1, late: false })
const at = { sessionId: 's', card: 'm:0' }
let folder = ''
afterEach(async () => {
  await rm(folder, { recursive: true, force: true })
})

it('takes one press of two at once, and still knows it after a restart', async () => {
  folder = await mkdtemp(join(tmpdir(), 'luma-cards-'))
  const open = () => createLumaStore<State>('cards', () => ({ chats: {} }), () => folder)
  const store = open()
  const press = (said: string, rev: number) => store.update((state) => changeCards(state, { do: 'pick', ...at, rev, picked: picked(said) }))
  expect(await Promise.all([press('按月份', 0), press('按用途', 0)])).toEqual([true, false])
  await store.update((state) => changeCards(state, { do: 'sent', ...at, rev: 1 }))
  await store.update((state) => changeCards(state, { do: 'tick', ...at, item: '1/a', on: true }))

  const again = open()
  expect((await again.read()).chats.s?.cards['m:0']).toMatchObject({ rev: 1, picked: { said: '按月份', sent: true }, ticks: { '1/a': true } })
  // An old look of the card, offering it anew, is refused; a change made knowingly is a press of its own.
  expect(await again.update((state) => changeCards(state, { do: 'pick', ...at, rev: 0, picked: picked('按用途') }))).toBe(false)
  expect(await again.update((state) => changeCards(state, { do: 'pick', ...at, rev: 1, picked: picked('按用途') }))).toBe(true)
  expect(JSON.parse(await readFile(join(folder, 'cards.json'), 'utf8')).chats.s.cards['m:0'].picked).toMatchObject({ said: '按用途', before: { said: '按月份' } })
})

it('gives a press back only when it never went out, and notes a question’s answer once', () => {
  const state: State = { chats: {} }
  changeCards(state, { do: 'pick', ...at, rev: 0, picked: picked('按月份') })
  expect(changeCards(state, { do: 'unsent', ...at, rev: 1 })).toBe(true)
  expect(state.chats.s?.cards['m:0']).toMatchObject({ rev: 2, picked: null })
  changeCards(state, { do: 'pick', ...at, rev: 2, picked: picked('按月份') })
  changeCards(state, { do: 'sent', ...at, rev: 3 })
  expect(changeCards(state, { do: 'unsent', ...at, rev: 3 })).toBe(false)
  const answer = { do: 'decided', sessionId: 's', item: 'p1', yes: true, at: 5 } as const
  expect(changeCards(state, { ...answer, line: '你同意了' })).toBe(true)
  expect(changeCards(state, { ...answer, line: '你没同意', yes: false })).toBe(false)
  expect(state.chats.s?.decided).toEqual([{ item: 'p1', line: '你同意了', yes: true, at: 5 }])
})

it('does not move a Bot up the list for answering another Bot when it never spoke to the owner', () => {
  const root = process.env.LUMA_ROOT
  process.env.LUMA_ROOT = 'x'
  try {
    const prompt = '──── From: ORCA_SESSION_ID:A (orca_session_id:a) (question) ────\nSubject: 问你一件事\n今天吃什么'
    const line = lineInsteadOfMail({ sessionId: 'never-spoke' as never, createdAt: 100, lastTurn: { state: 'settled', at: 9_000, prompt, reply: 'NO_REPLY' } })
    expect(line).toEqual({ asked: null, said: null, at: 100 })
  } finally {
    if (root === undefined) {
      delete process.env.LUMA_ROOT
    } else {
      process.env.LUMA_ROOT = root
    }
  }
})
