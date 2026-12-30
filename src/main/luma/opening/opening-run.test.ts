import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OPENING_LIMITS, type OpeningSaid } from '../../../shared/luma/opening'
import { OpeningRun, type OpeningHost, type OpeningWindows } from './opening-run'

const PAGE = { bot: { x: 10, y: 20, width: 96, height: 96 }, paper: 'rgb(243, 243, 242)' }

function stage(over: Partial<OpeningHost> = {}) {
  let say: (what: OpeningSaid) => void = () => {}
  const windows = {
    start: vi.fn(),
    target: vi.fn(),
    leave: vi.fn(),
    destroy: vi.fn()
  } satisfies OpeningWindows
  const host = {
    whyNot: vi.fn(async () => null as string | null),
    open: vi.fn(async (said: (what: OpeningSaid) => void): Promise<OpeningWindows> => {
      say = said
      return windows
    }),
    reveal: vi.fn(),
    target: vi.fn((page) => ({ window: { x: 0, y: 0, width: 800, height: 600 }, bot: page.bot, paper: page.paper })),
    focus: vi.fn(),
    note: vi.fn(),
    ...over
  } satisfies OpeningHost
  const run = new OpeningRun(host)
  const ends: string[] = []
  const play = (): void => void run.play().then((end) => ends.push(end))
  return { run, host, windows, ends, play, say: (what: OpeningSaid) => say(what) }
}
const pass = (ms: number): Promise<unknown> => vi.advanceTimersByTimeAsync(ms)

beforeEach(() => void vi.useFakeTimers())
afterEach(() => {
  // Whatever happened, nothing may still be waiting to touch the screen.
  expect(vi.getTimerCount()).toBe(0)
  vi.useRealTimers()
})

describe('OpeningRun', () => {
  it('turns its card into the window and then takes its own windows away', async () => {
    const s = stage()
    s.play()
    await pass(0)
    expect(s.windows.start).toHaveBeenCalledOnce()
    expect(s.host.reveal).not.toHaveBeenCalled()
    s.say('up')
    await pass(0)
    expect(s.ends).toEqual(['landed'])
    // The page behind it is not there yet.
    expect(s.host.reveal).not.toHaveBeenCalled()
    await s.run.land(PAGE)
    await pass(0)
    expect(s.host.reveal).toHaveBeenCalled()
    expect(s.windows.target).toHaveBeenCalledWith(expect.objectContaining({ bot: PAGE.bot }))
    expect(s.windows.destroy).not.toHaveBeenCalled()
    s.say('gone')
    await pass(0)
    expect(s.windows.destroy).toHaveBeenCalledOnce()
    expect(s.run.busy).toBe(false)
    expect(s.ends).toEqual(['landed'])
  })

  it('goes away at once when a key or a click skips it, and says so once', async () => {
    const s = stage()
    s.play()
    await pass(3000)
    s.say('skip')
    s.say('skip')
    s.say('gone')
    await pass(0)
    expect(s.ends).toEqual(['over'])
    expect(s.windows.leave).toHaveBeenCalledOnce()
    await pass(250)
    expect(s.windows.destroy).toHaveBeenCalledOnce()
    await s.run.land(PAGE)
    await pass(0)
    expect(s.host.reveal).toHaveBeenCalled()
    expect(s.windows.target).not.toHaveBeenCalled()
    expect(s.run.busy).toBe(false)
  })

  it('brings the main window up even when no page ever answers', async () => {
    const s = stage()
    s.play()
    await pass(100)
    s.say('skip')
    await pass(OPENING_LIMITS.page)
    expect(s.host.reveal).toHaveBeenCalled()
    expect(s.windows.destroy).toHaveBeenCalled()
  })

  it('ends by itself when it runs over', async () => {
    const s = stage()
    s.play()
    await pass(OPENING_LIMITS.whole + 10)
    expect(s.ends).toEqual(['over'])
    expect(s.host.reveal).toHaveBeenCalled()
    await pass(300)
    expect(s.windows.destroy).toHaveBeenCalled()
    expect(s.run.busy).toBe(false)
  })

  it('does not wait for ever for the card to become the window', async () => {
    const s = stage()
    s.play()
    await pass(0)
    s.say('up')
    await pass(OPENING_LIMITS.page + OPENING_LIMITS.land + 10)
    expect(s.windows.destroy).toHaveBeenCalledOnce()
    expect(s.run.busy).toBe(false)
  })

  it.each([
    ['there is nothing to show', { whyNot: async () => 'remote desktop' }],
    ['asking whether to show it fails', { whyNot: () => Promise.reject(new Error('no')) }],
    ['the screen can not be looked at', { open: () => Promise.reject(new Error('no picture of the screen')) }]
  ])('goes on to the name when %s', async (_name, over) => {
    const s = stage(over)
    s.play()
    await pass(0)
    expect(s.ends).toEqual(['over'])
    await s.run.land(PAGE)
    await pass(0)
    expect(s.host.reveal).toHaveBeenCalled()
    expect(s.run.busy).toBe(false)
  })

  it('puts windows away that are ready only after it gave up', async () => {
    const late = Promise.withResolvers<OpeningWindows>()
    const s = stage({ open: () => late.promise })
    s.play()
    await pass(OPENING_LIMITS.load)
    expect(s.ends).toEqual(['over'])
    await pass(OPENING_LIMITS.page)
    late.resolve(s.windows)
    await pass(0)
    expect(s.windows.destroy).toHaveBeenCalledOnce()
    expect(s.windows.start).not.toHaveBeenCalled()
  })

  it.each(['broken', 'weak'] as const)('goes on to the name when its window says %s', async (what) => {
    const s = stage()
    s.play()
    await pass(1000)
    s.say(what)
    await pass(300)
    expect(s.ends).toEqual(['over'])
    expect(s.windows.destroy).toHaveBeenCalled()
    await pass(OPENING_LIMITS.page)
    expect(s.host.reveal).toHaveBeenCalled()
  })

  it('leaves nothing behind when putting it away throws too', async () => {
    const s = stage({
      reveal: vi.fn(() => {
        throw new Error('gone')
      }),
      target: () => {
        throw new Error('no window')
      }
    })
    s.play()
    await pass(0)
    s.say('up')
    await pass(OPENING_LIMITS.page)
    expect(s.windows.destroy).toHaveBeenCalledOnce()
    expect(s.run.busy).toBe(false)
  })

  it('stops at any moment, and can be watched again', async () => {
    const s = stage()
    s.play()
    await pass(500)
    s.run.stop()
    await pass(300)
    expect(s.ends).toEqual(['over'])
    expect(s.windows.destroy).toHaveBeenCalled()
    s.play()
    await pass(0)
    expect(s.host.open).toHaveBeenCalledTimes(2)
    s.say('up')
    await pass(0)
    s.run.stop()
    await pass(OPENING_LIMITS.page + 10)
    expect(s.ends).toEqual(['over', 'landed'])
    expect(s.run.busy).toBe(false)
  })

  it('plays once however often it is asked meanwhile', async () => {
    const s = stage()
    s.play()
    s.play()
    await pass(0)
    expect(s.host.open).toHaveBeenCalledOnce()
    s.run.stop()
    await pass(300)
    expect(s.ends).toEqual(['over', 'over'])
  })
})
