// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OPENING_LIMITS, type OpeningApi, type OpeningEnd } from '../../../../shared/luma/opening'
import { showOpening } from './opening-handoff'

const pass = (ms: number): Promise<unknown> => vi.advanceTimersByTimeAsync(ms)
let answer: (end: OpeningEnd) => void
let api: { [K in keyof OpeningApi]: ReturnType<typeof vi.fn<OpeningApi[K]>> }

beforeEach(() => {
  vi.useFakeTimers()
  api = {
    play: vi.fn<OpeningApi['play']>(() => new Promise((resolve) => (answer = resolve))),
    land: vi.fn<OpeningApi['land']>(async () => {}),
    stop: vi.fn<OpeningApi['stop']>(async () => {}),
    first: vi.fn<OpeningApi['first']>(async () => 'yes'),
    grow: vi.fn<OpeningApi['grow']>(async () => {})
  }
  Reflect.set(window, 'api', { lumaOpening: api })
  // happy-dom has no layout to look through.
  Reflect.set(document, 'elementsFromPoint', () => [document.body])
})
afterEach(async () => {
  await pass(60_000)
  vi.useRealTimers()
  document.body.innerHTML = ''
})

function bot(size: number): HTMLElement {
  const box = document.createElement('span')
  box.dataset.welcomeBot = ''
  box.getBoundingClientRect = () => new DOMRect(300, 120, size, size)
  return box
}

describe('showOpening', () => {
  it('says once that the card is up, then lets go only when the Bot of the first page is drawn', async () => {
    const done = vi.fn(() => document.body.append(bot(128)))
    showOpening(done)
    await pass(0)
    expect(done).not.toHaveBeenCalled()
    answer('landed')
    await pass(200)
    expect(done).toHaveBeenCalledOnce()
    expect(api.land).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ bot: { x: 300, y: 120, width: 128, height: 128 } })
    )
  })

  it('goes on with nothing drawn at all', async () => {
    const done = vi.fn()
    showOpening(done)
    await pass(0)
    answer('over')
    await pass(OPENING_LIMITS.page)
    expect(done).toHaveBeenCalledOnce()
    expect(api.land).toHaveBeenCalledWith(expect.objectContaining({ bot: null }))
  })

  it.each([
    ['refuses', () => Promise.reject(new Error('no'))],
    ['is not there', undefined]
  ])('goes on when the main process %s', async (_name, play) => {
    if (play) {
      api.play.mockImplementation(play)
    } else {
      Reflect.set(window, 'api', {})
    }
    const done = vi.fn()
    showOpening(done)
    await pass(0)
    expect(done).toHaveBeenCalledOnce()
  })

  it('goes on by itself when no answer ever comes', async () => {
    const done = vi.fn()
    showOpening(done)
    await pass(39_000)
    expect(done).toHaveBeenCalledOnce()
  })

  it('takes the opening away when the page goes first, and says nothing any more', async () => {
    const done = vi.fn()
    const leave = showOpening(done)
    await pass(0)
    leave()
    await pass(0)
    expect(api.stop).toHaveBeenCalledOnce()
    answer('over')
    await pass(200)
    expect(done).not.toHaveBeenCalled()
  })

  it('keeps it when it is only put back, as React does while developing', async () => {
    const [first, second] = [vi.fn(), vi.fn()]
    showOpening(first)()
    showOpening(second)
    await pass(0)
    expect(api.stop).not.toHaveBeenCalled()
    expect(api.play).toHaveBeenCalledOnce()
    answer('over')
    await pass(OPENING_LIMITS.page)
    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledOnce()
    expect(api.land).toHaveBeenCalledOnce()
  })
})
