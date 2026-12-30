// @vitest-environment happy-dom
import { useSyncExternalStore } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Bot } from '../../../../shared/bot-types'
import type { LumaBook, LumaMade } from '../../../../shared/luma/book'

const mocks = vi.hoisted(() => {
  const bookListeners = new Set<() => void>()
  let bookValue: LumaBook | null = null
  return {
    book: {
      get current() {
        return bookValue
      },
      set current(next: LumaBook | null) {
        bookValue = next
        bookListeners.forEach((listener) => listener())
      },
      subscribe(listener: () => void) {
        bookListeners.add(listener)
        return () => bookListeners.delete(listener)
      }
    },
    bots: { current: [] as { id: string; hostId: string; name: string }[] },
    change: vi.fn(),
    read: vi.fn(),
    accept: vi.fn(),
    decline: vi.fn(),
    keep: vi.fn(),
    keepByBot: vi.fn(),
    back: vi.fn(),
    page: vi.fn(),
    open: vi.fn(),
    error: vi.fn()
  }
})
vi.mock('../backend/book-calls', () => ({
  changeBook: mocks.change,
  useBook: () => useSyncExternalStore(mocks.book.subscribe, () => mocks.book.current),
  lumaMade: {
    read: mocks.read,
    accept: mocks.accept,
    decline: mocks.decline,
    keep: mocks.keep,
    keepByBot: mocks.keepByBot,
    back: mocks.back
  }
}))
vi.mock('@/lib/bot-catalog', () => ({ refreshBotHost: vi.fn().mockResolvedValue(undefined), useBots: () => mocks.bots.current }))
vi.mock('../../../../shared/execution-host/execution-host', async (original) => ({
  ...(await original<object>()),
  LOCAL_EXECUTION_HOST_ID: 'local'
}))
vi.mock('../bots/bot-actions', () => ({ lumaError: mocks.error, openLumaBot: mocks.open }))
vi.mock('../bots/LumaAvatar', () => ({ LumaAvatar: () => <i />, LumaPicture: () => <i /> }))
vi.mock('../state/look', () => ({ calm: () => true }))
vi.mock('../state/panel-page', () => ({ openPanelPage: mocks.page }))
const { isLumaMark, LumaNoteLine } = await import('./LumaNoteLine')

const bot = { id: 'a', hostId: 'local', name: '账本' } as unknown as Bot
const line = (id: string, text: string) => <LumaNoteLine id={id} text={text} bot={bot} fresh={false} />
const press = (name: string): Promise<void> => act(async () => void fireEvent.click(screen.getByRole('button', { name })))
beforeEach(() => {
  vi.clearAllMocks()
  mocks.change.mockResolvedValue({})
})
afterEach(cleanup)

it('knows its two lines by their id, as it is or written into another', () => {
  expect(['luma-note:skill-ab12ab12ab', 'x/luma-note%3Amade-ab12ab12ab', 'status:luma-note:made-ab12ab12ab:0f3c'].map(isLumaMark)).toEqual([true, true, true])
  expect(['luma-note', 'luma-note:', 'luma-silent:x', 'm1'].map(isLumaMark)).toEqual([false, false, false, false])
})

describe('学会了', () => {
  const skill = { id: 'ab12ab12ab', name: '记一笔账', when: 'x', steps: ['x'], on: true, at: 1 }
  it('is one line that can be taken back and brought back, and opens the page', async () => {
    mocks.book.current = { skills: [skill], rules: [], reach: 'ask' }
    const { rerender } = render(line('luma-note:skill-ab12ab12ab', '已添加技能「记一笔账」'))
    await press('已添加技能「记一笔账」')
    expect(mocks.page).toHaveBeenCalledWith('a', 'skills', 'ab12ab12ab')
    await press('撤销')
    expect(mocks.change).toHaveBeenLastCalledWith({ do: 'skill-drop', botId: 'a', id: 'ab12ab12ab', how: 'undone' })
    act(() => {
      mocks.book.current = { skills: [{ ...skill, gone: 'undone' }], rules: [], reach: 'ask' }
    })
    rerender(line('luma-note:skill-ab12ab12ab', '已添加技能「记一笔账」'))
    expect(screen.getByText('已撤销「记一笔账」')).toBeTruthy()
    await press('恢复')
    expect(mocks.change).toHaveBeenLastCalledWith({ do: 'skill-back', botId: 'a', id: 'ab12ab12ab' })
  })
  it('stays a plain line when nothing is known of it', () => {
    mocks.book.current = null
    const { container } = render(line('luma-note:skill-ab12ab12ab', '已添加技能「记一笔账」'))
    expect(container.textContent).toBe('已添加技能「记一笔账」')
    expect(screen.queryByRole('button')).toBeNull()
  })
})

describe('建 Bot 卡', () => {
  const pending: LumaMade = {
    id: '09ab09ab09',
    status: 'pending',
    botId: null,
    name: '账本',
    job: '记每天花了多少',
    face: { who: 'axolotl', color: 0 },
    rules: ['先报数字'],
    talked: false,
    kept: false
  }
  const created: LumaMade = { ...pending, status: 'created', botId: 'n' }
  const show = async (now: LumaMade): Promise<HTMLElement> => {
    mocks.read.mockResolvedValue(now)
    const { container } = render(line('luma-note:made-09ab09ab09', '要建「账本」吗？'))
    await act(async () => undefined)
    return container
  }
  beforeEach(() => {
    mocks.bots.current = []
  })

  it('shows name, the whole job, and only 建立/不建 before creation (no rules or old buttons)', async () => {
    // An older card still has examples kept with it.
    const container = await show({ ...pending, examples: ['午饭 28'] } as LumaMade)
    expect(container.textContent).toContain('账本')
    expect(container.textContent).toContain('记每天花了多少')
    expect(container.textContent).not.toMatch(/示例|午饭/)
    expect(container.textContent).not.toContain('先报数字')
    expect(screen.getByRole('button', { name: '创建' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '取消' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: '去聊天' })).toBeNull()
    expect(screen.queryByRole('button', { name: '改一下' })).toBeNull()
    expect(screen.queryByRole('button', { name: '不要了' })).toBeNull()
  })

  it('says a long duty in its first sentence, with the rest a click away', async () => {
    const container = await show({ ...pending, job: '盯竞品价格。每周一查三家，交一份表。' })
    expect(container.querySelector('.lm-born b + small')?.textContent).toBe('盯竞品价格')
    expect(container.querySelector('details')?.textContent).toContain('每周一查三家，交一份表')
  })

  it('creates on 「建立」, and makes the card open the chat', async () => {
    mocks.accept.mockImplementation(async () => {
      mocks.bots.current = [{ id: 'n', hostId: 'local', name: '账本' }]
      mocks.read.mockResolvedValue(created)
      return created
    })
    await show(pending)
    await press('创建')
    expect(mocks.accept).toHaveBeenCalledWith('09ab09ab09', undefined)

    // Click the card body -> opens chat directly
    await press('进入「账本」的对话')
    expect(mocks.open).toHaveBeenCalledWith({ id: 'n', hostId: 'local', name: '账本' })
  })

  it('collapses to one line 「没建」 on 「不建」', async () => {
    mocks.decline.mockResolvedValue({ ...pending, status: 'declined', botId: null })
    await show(pending)
    await press('取消')
    expect(mocks.decline).toHaveBeenCalledWith('09ab09ab09')
    expect(screen.getByRole('status').textContent).toBe('已取消')
  })

  it('shows 「已删除 · 恢复」 after sidebar deletion and restores on click', async () => {
    mocks.bots.current = []
    await show({ ...created, botId: null, kept: true })
    expect(screen.getByRole('status').textContent).toContain('已删除「账本」')
    expect(screen.getByRole('status').textContent).toContain('·')
    mocks.back.mockImplementation(async () => {
      mocks.bots.current = [{ id: 'n', hostId: 'local', name: '账本' }]
      return created
    })
    await press('恢复')
    expect(mocks.back).toHaveBeenCalledWith('09ab09ab09')
  })

  it('renders legacy created cards cleanly, and omits 恢复 when deleted elsewhere', async () => {
    mocks.bots.current = [{ id: 'n', hostId: 'local', name: '行程' }]
    const legacy: LumaMade = { id: '09ab09ab09', status: 'created', botId: 'n', name: '行程', job: '管出门', face: null, rules: ['旧规则'], talked: false, kept: false }
    const container = await show(legacy)
    expect(container.textContent).toContain('管出门')
    expect(container.textContent).not.toContain('旧规则')
    await press('进入「行程」的对话')
    expect(mocks.open).toHaveBeenCalledOnce()

    cleanup()
    mocks.bots.current = []
    await show({ ...legacy, botId: null, kept: false })
    expect(screen.queryByRole('button', { name: '恢复' })).toBeNull()
  })
})
