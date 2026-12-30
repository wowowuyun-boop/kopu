// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Bot } from '../../../../shared/bot-types'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import type { LumaBotCard } from '../../../../shared/luma/views'

const mocks = vi.hoisted(() => ({
  saveLumaBot: vi.fn(),
  readBotCard: vi.fn(),
  toastError: vi.fn(),
  placeLevel: 'ask' as 'ask' | 'work' | 'all',
  useBook: vi.fn((_botId: string, _again?: string) => ({ skills: [], rules: [{ id: 'r', text: '说短一点', at: 1 }], reach: 'ask' as const }))
}))

vi.mock('sonner', () => ({
  toast: { error: mocks.toastError }
}))
vi.mock('@/components/bots/use-bot-agent-choices', () => ({
  useBotAgentMenu: () => ({ choices: ['dsh'], defaultAgent: 'dsh' })
}))
vi.mock('@/store/use-app-store-keys', () => ({
  useAppStoreKey: () => ({})
}))
vi.mock('../backend/accounts', () => ({
  useLumaAccounts: () => ({
    codex: { state: 'out' },
    antigravity: { state: 'out' }
  }),
  lumaAgentName: () => 'DeepSeek'
}))
vi.mock('../backend/luma-calls', () => ({
  readBotCard: mocks.readBotCard,
  useLumaFaces: () => ({ state: 'ready', value: { faces: {} } }),
  lumaKeys: { list: () => Promise.resolve([{ provider: 'deepseek', saved: true }]) }
}))
vi.mock('../backend/models', () => ({ useLumaModels: () => [] }))
vi.mock('../backend/timers', () => ({
  useLumaTimers: () => ({ timers: [], failed: false, act: vi.fn() })
}))
vi.mock('../cub/use-faces', () => ({
  useLumaPic: () => ({ kind: 'face', face: { who: 'shark', color: 0 } })
}))
vi.mock('../shell/use-bot-menu', () => ({
  useRemoveBot: () => vi.fn().mockResolvedValue(false)
}))
vi.mock('../place/PanelPlace', () => ({
  PanelPlace: () => null
}))
vi.mock('../place/use-place', () => ({
  useLumaPlace: () => ({ place: { level: mocks.placeLevel }, folderItems: [], levelItems: [], pickLevel: vi.fn() })
}))
vi.mock('./BotModel', () => ({
  BotModel: () => null
}))
vi.mock('./BotFace', () => ({
  BotFace: () => null
}))
vi.mock('@/components/dismiss/confirmation/confirmation-dialog-context', () => ({ useConfirmationDialog: () => vi.fn() }))
vi.mock('./BotMemory', () => ({
  BotMemoryContent: () => <div data-testid="memory-content" />
}))
vi.mock('../backend/book-calls', () => ({
  changeBook: vi.fn(),
  readBook: () => Promise.resolve(),
  useBook: (botId: string, again?: string) => mocks.useBook(botId, again)
}))
vi.mock('./bot-actions', async () => {
  const { formatLumaErrorWords } = await import('./error-words')
  return {
    saveLumaBot: mocks.saveLumaBot,
    lumaErrorWords: (error: unknown) => formatLumaErrorWords(error)
  }
})

import { openPanelPage } from '../state/panel-page'
import { LumaBotPanel } from './LumaBotPanel'

const makeBot = (id: string, name: string): Bot =>
  ({
    id,
    hostId: LOCAL_EXECUTION_HOST_ID,
    name,
    agent: 'dsh',
    permissionMode: 'ask',
    createdAt: 100
  }) as Bot

describe('LumaBotPanel inline edit fixes', () => {
  afterEach(() => {
    cleanup()
  })

  beforeEach(() => {
    mocks.saveLumaBot.mockReset()
    mocks.saveLumaBot.mockResolvedValue(undefined)
    mocks.readBotCard.mockReset()
    mocks.toastError.mockReset()
  })

  it('locks intro input while card is loading, and pressing Esc in name or intro reverts without saving', async () => {
    let resolveCard!: (card: LumaBotCard) => void
    mocks.readBotCard.mockReturnValue(
      new Promise<LumaBotCard>((resolve) => {
        resolveCard = resolve
      })
    )

    const bot = makeBot('bot-esc', '全能王')
    render(<LumaBotPanel bot={bot} open overlay={false} onClose={() => {}} />)

    const nameInput = screen.getByLabelText('名称') as HTMLInputElement
    const descInput = screen.getByLabelText('介绍') as HTMLInputElement

    // Fix 5a: intro input is locked until card finishes loading.
    expect(descInput.disabled).toBe(true)

    await act(async () => {
      resolveCard({ purpose: '原来的介绍', facts: [], notes: [] })
    })
    expect(descInput.disabled).toBe(false)
    expect(descInput.value).toBe('原来的介绍')

    // Fix 1a: edit name, press Esc -> reverts and does NOT save (even though Esc calls blur()).
    fireEvent.focus(nameInput)
    fireEvent.change(nameInput, { target: { value: '临时改的名字' } })
    fireEvent.keyDown(nameInput, { key: 'Escape' })
    fireEvent.blur(nameInput)
    expect(nameInput.value).toBe('全能王')
    expect(mocks.saveLumaBot).not.toHaveBeenCalled()

    // Fix 1b: edit intro, press Esc -> reverts and does NOT save.
    fireEvent.focus(descInput)
    fireEvent.change(descInput, { target: { value: '临时改的介绍' } })
    fireEvent.keyDown(descInput, { key: 'Escape' })
    fireEvent.blur(descInput)
    expect(descInput.value).toBe('原来的介绍')
    expect(mocks.saveLumaBot).not.toHaveBeenCalled()
  })

  it('flushes dirty name synchronously on window beforeunload without blocking window close', async () => {
    mocks.readBotCard.mockResolvedValue({ purpose: '旧介绍', facts: [], notes: [] })
    const bot = makeBot('bot-close', '账本')
    render(<LumaBotPanel bot={bot} open overlay={false} onClose={() => {}} />)

    await act(async () => {
      await Promise.resolve()
    })

    const nameInput = screen.getByLabelText('名称') as HTMLInputElement
    fireEvent.focus(nameInput)
    fireEvent.change(nameInput, { target: { value: '关窗前改名' } })

    const event = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(event)

    // Must NOT block closing the window.
    expect(event.defaultPrevented).toBe(false)
    // Must have dispatched save synchronously!
    expect(mocks.saveLumaBot).toHaveBeenCalledTimes(1)
    expect(mocks.saveLumaBot.mock.calls[0]?.[1]).toMatchObject({ name: '关窗前改名' })
  })

  it('shows a Chinese toast naming the Bot when a save fails after switching away', async () => {
    mocks.readBotCard.mockResolvedValue({ purpose: '旧介绍', facts: [], notes: [] })
    let rejectSave!: (err: Error) => void
    mocks.saveLumaBot.mockReturnValue(
      new Promise<void>((_, reject) => {
        rejectSave = reject
      })
    )

    const botA = makeBot('bot-ro', '小禾')
    const botB = makeBot('bot-other', '翻译')
    const { rerender } = render(<LumaBotPanel bot={botA} open overlay={false} onClose={() => {}} />)

    await act(async () => {
      await Promise.resolve()
    })

    const descInput = screen.getByLabelText('介绍') as HTMLInputElement
    fireEvent.focus(descInput)
    fireEvent.change(descInput, { target: { value: '改只读介绍' } })

    // Switch immediately to another Bot without blurring first (triggers flushInline on unmount of botA).
    rerender(<LumaBotPanel bot={botB} open overlay={false} onClose={() => {}} />)

    await act(async () => {
      rejectSave(
        new Error("EPERM: operation not permitted, open 'C:\\Users\\demo\\Lumako-资料栏测试\\SOUL.md'")
      )
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(mocks.toastError).toHaveBeenCalledTimes(1)
    const msg = String(mocks.toastError.mock.calls[0]?.[0] ?? '')
    expect(msg).toContain('「小禾」')
    expect(msg).toContain('只读')
    expect(msg).not.toMatch(/EPERM|SOUL\.md|C:\\/)
  })

  it('shows the save checkmark beside the edited field only after save succeeds, never on failure', async () => {
    mocks.readBotCard.mockResolvedValue({ purpose: '旧介绍', facts: [], notes: [] })
    let resolveSave!: () => void
    mocks.saveLumaBot.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        resolveSave = resolve
      })
    )

    const bot = makeBot('bot-mark', '小墨')
    const { container } = render(<LumaBotPanel bot={bot} open overlay={false} onClose={() => {}} />)

    await act(async () => {
      await Promise.resolve()
    })

    const nameInput = screen.getByLabelText('名称') as HTMLInputElement
    fireEvent.focus(nameInput)
    fireEvent.change(nameInput, { target: { value: '小墨新名' } })
    fireEvent.blur(nameInput)

    // Still saving -> checkmark must NOT appear yet!
    expect(container.querySelector('.lm-saved-mark')).toBeNull()

    // Save succeeds -> checkmark appears!
    await act(async () => {
      resolveSave()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(container.querySelector('.lm-saved-mark')).not.toBeNull()

    // Next edit fails -> no new checkmark on purpose, inline error shown instead
    mocks.saveLumaBot.mockRejectedValueOnce(new Error('disk full'))
    const descInput = screen.getByLabelText('介绍') as HTMLInputElement
    fireEvent.focus(descInput)
    fireEvent.change(descInput, { target: { value: '失败介绍' } })
    fireEvent.blur(descInput)

    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(container.querySelector('.lm-panel-wrong')?.textContent).toBeTruthy()
    expect(container.querySelectorAll('.lm-saved-field')).toHaveLength(1)
  })

  it('renders panel entrance state and tracks sub-view forward/back directions', async () => {
    mocks.readBotCard.mockResolvedValue({ purpose: '旧介绍', facts: [], notes: [] })
    const bot = makeBot('bot-feel', '全能王')
    const { container } = render(
      <LumaBotPanel bot={bot} open overlay={false} enterMode="open" enterSeq={1} onClose={() => {}} />
    )

    await act(async () => {
      await Promise.resolve()
    })

    expect(container.querySelector('.lm-panel-root')?.getAttribute('data-enter')).toBe('open')

    // Enter 记忆 -> forward slide
    fireEvent.click(screen.getByRole('button', { name: /记忆/ }))
    expect(container.querySelector('.lm-panel-sub')?.getAttribute('data-sub-dir')).toBe('forward')

    // Return -> back slide
    fireEvent.click(screen.getByRole('button', { name: '记忆' }))
    expect(container.querySelector('.lm-panel-root')?.getAttribute('data-sub-dir')).toBe('back')
  })
  it('has a page for its rules, and goes straight to a skill the chat points to, once', async () => {
    mocks.readBotCard.mockResolvedValue({ purpose: '', facts: [], notes: [] })
    const bot = makeBot('bot-book', '账本')
    const { container } = render(<LumaBotPanel bot={bot} open overlay={false} onClose={() => {}} />)
    await act(async () => {
      await Promise.resolve()
    })
    fireEvent.click(screen.getByRole('button', { name: /规则/ }))
    expect(container.querySelector('.lm-rule-text')?.textContent).toBe('说短一点')
    act(() => openPanelPage('bot-book', 'skills', 's'))
    expect(container.querySelector('.lm-panel-back')?.textContent).toBe('技能')
    fireEvent.click(screen.getByRole('button', { name: '技能' }))
    expect(container.querySelector('.lm-panel-root')).not.toBeNull()
    cleanup()
    const again = render(<LumaBotPanel bot={bot} open overlay={false} onClose={() => {}} />)
    expect(again.container.querySelector('.lm-panel-root')).not.toBeNull()
  })

  it('passes place.level into useBook so toggling work <-> all refreshes an open rules page immediately', async () => {
    mocks.readBotCard.mockResolvedValue({ purpose: '', facts: [], notes: [] })
    mocks.placeLevel = 'work'
    const bot = { ...makeBot('bot-level', '账本'), permissionMode: 'full-access' as const }
    const { rerender } = render(<LumaBotPanel bot={bot} open overlay={false} onClose={() => {}} />)
    await act(async () => {
      await Promise.resolve()
    })
    expect(mocks.useBook).toHaveBeenLastCalledWith('bot-level', 'full-access work dsh')
    mocks.placeLevel = 'all'
    rerender(<LumaBotPanel bot={bot} open overlay={false} onClose={() => {}} />)
    expect(mocks.useBook).toHaveBeenLastCalledWith('bot-level', 'full-access all dsh')
    mocks.placeLevel = 'ask'
  })
})
