// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Bot } from '../../../../shared/bot-types'
import type { LinkPhase, LoginAi } from './use-linking'

const mocks = vi.hoisted(() => ({
  linked: (() => {}) as (ai: LoginAi) => void,
  phase: 'load' as LinkPhase,
  signedIn: false,
  go: vi.fn(),
  cancel: vi.fn(),
  link: vi.fn(async () => []),
  updateBot: vi.fn(async (bot: object, change: object) => ({ ...bot, ...change })),
  setFace: vi.fn(async () => {}),
  grow: vi.fn(async () => {})
}))
vi.mock('@/components/agent/icons/AgentIcon', () => ({ AgentIcon: () => null }))
vi.mock('@/lib/bot-catalog', () => ({ updateBot: mocks.updateBot }))
vi.mock('../backend/luma-calls', () => ({ lumaKeys: { link: mocks.link }, lumaFaces: { set: mocks.setFace } }))
vi.mock('../bots/bot-actions', () => ({
  lumaError: vi.fn(),
  lumaErrorWords: (error: Error) => error.message,

}))
vi.mock('../bots/LumaBrand', () => ({ LumaBrand: () => null }))
vi.mock('./BotView', () => ({ BotView: () => null, ShapeFace: () => null }))
vi.mock('../welcome/opening-handoff', () => ({ showOpening: (then: () => void) => (then(), () => {}) }))
vi.mock('./use-linking', () => ({
  useLinking: (_asked: LoginAi | null, onLinked: (ai: LoginAi) => void) => {
    mocks.linked = onLinked
    const one = {
      phase: mocks.phase,
      program: { missing: true, checking: false, size: '第一次要下载，约 90 MB', step: null, wrong: null },
      checking: false,
      signedIn: mocks.signedIn,
      code: null,
      go: mocks.go,
      cancel: mocks.cancel
    }
    return { codex: one, antigravity: one }
  }
}))
const { FirstRun } = await import('./FirstRun')

const bot = { id: 'b1', hostId: 'local', name: 'Lumako', agent: 'dsh' } as unknown as Bot
const done = vi.fn()
const press = async (words: string): Promise<void> => act(async () => void fireEvent.click(screen.getByRole('button', { name: words })))
const pick = async (words: RegExp): Promise<void> => act(async () => void fireEvent.click(screen.getByRole('radio', { name: words })))
const open = async (rehearsal = false): Promise<void> => {
  render(<FirstRun bot={bot} rehearsal={rehearsal} onDone={done} />)
  await press('开始')
}

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  vi.clearAllMocks()
  mocks.link.mockImplementation(async () => [])
  Object.assign(mocks, { phase: 'load', signedIn: false })
  document.body.innerHTML = '<div id="root"></div>'
  Reflect.set(window, 'api', { lumaOpening: { grow: mocks.grow }, shell: { openUrl: vi.fn() } })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

it('says 已经连上 only after DeepSeek took the key, and saves the name, the AI and the look at the end', async () => {
  await open()
  expect(document.getElementById('root')!.hasAttribute('inert')).toBe(true)
  fireEvent.change(screen.getByLabelText('名称'), { target: { value: ' 麻薯 ' } })
  await press('继续')
  await pick(/DeepSeek/)
  await press('填写密钥')
  mocks.link.mockRejectedValueOnce(new Error('这串密钥连不上，看看是不是少复制了几个字。'))
  fireEvent.change(screen.getByLabelText('密钥'), { target: { value: 'sk-short' } })
  await press('连接')
  expect(screen.getByRole('alert').textContent).toContain('连不上')
  expect(screen.queryByText('已连接')).toBeNull()
  await press('连接')
  expect(screen.getByText('已连接')).toBeTruthy()
  expect(mocks.updateBot).not.toHaveBeenCalled()
  await press('开始对话')
  await act(async () => vi.advanceTimersByTimeAsync(1500))
  expect(mocks.updateBot).toHaveBeenCalledExactlyOnceWith(bot, { name: '麻薯', agent: 'dsh' })
  expect(mocks.setFace).toHaveBeenCalledExactlyOnceWith('b1', { who: 'frog', color: 0 })
  expect(JSON.parse(localStorage.getItem('lumako.first-look')!)).toMatchObject({ botId: 'b1', shape: 'frog' })
  expect(mocks.grow).toHaveBeenCalledOnce()
  expect(done).toHaveBeenCalledOnce()
  cleanup()
  expect(document.getElementById('root')!.hasAttribute('inert')).toBe(false)
})

it('goes on by itself once signed in, and not for a sign-in that was given up', async () => {
  await open()
  await press('跳过')
  await pick(/ChatGPT/)
  await press('下载 ChatGPT')
  expect(mocks.go).toHaveBeenCalledOnce()
  expect(screen.getByText('正在下载 ChatGPT')).toBeTruthy()
  await press('取消')
  expect(mocks.cancel).toHaveBeenCalledOnce()
  await act(async () => mocks.linked('codex'))
  expect(screen.queryByText('已连接')).toBeNull()
  await press('下载 ChatGPT')
  await act(async () => mocks.linked('codex'))
  expect(screen.getByText('已连接')).toBeTruthy()
})

it('lets them in without any AI, and leaves the Bot’s own as it was', async () => {
  await open()
  await press('跳过')
  await press('稍后选择')
  expect(screen.queryByText('已连接')).toBeNull()
  await press('进入应用')
  await act(async () => vi.advanceTimersByTimeAsync(1500))
  expect(mocks.updateBot).toHaveBeenCalledWith(bot, { name: '呱呱' })
  expect(done).toHaveBeenCalledOnce()
})

it('is not held up by a save that never ends', async () => {
  mocks.updateBot.mockImplementationOnce(() => new Promise(() => {}))
  await open()
  await press('跳过')
  await press('稍后选择')
  await press('进入应用')
  await act(async () => vi.advanceTimersByTimeAsync(9000))
  expect(done).toHaveBeenCalledOnce()
})

it('a rehearsal fetches, signs in to and saves nothing', async () => {
  await open(true)
  await press('跳过')
  await pick(/Antigravity/)
  await press('下载 Antigravity')
  expect(screen.getByText('未登录')).toBeTruthy()
  await press('进入应用')
  await act(async () => vi.advanceTimersByTimeAsync(1500))
  expect([mocks.go, mocks.link, mocks.updateBot, mocks.setFace].map((mock) => mock.mock.calls.length)).toEqual([0, 0, 0, 0])
  expect(localStorage.length).toBe(0)
  expect(done).toHaveBeenCalledOnce()
})
