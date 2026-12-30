// @vitest-environment happy-dom
// 卡片点一次就完成登录；答过的收成一行。
import { useSyncExternalStore } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { LumaConnectCard as Card } from '../../../../shared/luma/connect-card'
import type { Connection } from '../pages/connection-entries'

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  connect: vi.fn(),
  cancel: vi.fn(),
  reopen: vi.fn(),
  state: { entry: {} as Partial<Connection> },
  listeners: new Set<() => void>()
}))
/** What the page's own logic says changes under the card. */
const now = (next: Partial<typeof mocks.state>): Promise<void> =>
  act(async () => {
    mocks.state = { ...mocks.state, ...next }
    mocks.listeners.forEach((listener) => listener())
  })
const useNow = (): typeof mocks.state =>
  useSyncExternalStore(
    (listener) => {
      mocks.listeners.add(listener)
      return () => mocks.listeners.delete(listener)
    },
    () => mocks.state
  )
vi.mock('@/runtime/rpc/calls/runtime-rpc-call', () => ({ callRuntimeRpc: mocks.rpc }))
vi.mock('../backend/luma-calls', () => ({ LUMA_HOME: {} }))
vi.mock('../bots/bot-actions', () => ({ lumaError: vi.fn() }))
vi.mock('../pages/use-connections', () => ({
  useConnections: () => ({
    loaded: true,
    list: [{ key: 'gmail', name: 'Gmail', app: 'gmail', server: { id: 's' }, linked: false, ...useNow().entry }],
    connect: mocks.connect,
    cancel: mocks.cancel,
    reopen: mocks.reopen,
    canReopen: true
  })
}))
const { LumaNoteLine } = await import('./LumaNoteLine')

let card: Card
const line = (id = '0123456789') => <LumaNoteLine id={`luma-note:connect-${id}:x`} text="是否连接「Gmail」？" bot={null} fresh={false} />
const press = (name: string): Promise<void> => act(async () => void fireEvent.click(screen.getByRole('button', { name })))
const answers = (): unknown[] => mocks.rpc.mock.calls.filter(([, method]) => method === 'luma.connect.answer').map(([, , params]) => params)

beforeEach(() => {
  vi.clearAllMocks()
  card = { id: '0123456789', app: 'gmail', name: 'Gmail', botId: 'a', status: 'open' }
  mocks.state = { entry: { state: 'off' } }
  mocks.rpc.mockImplementation(async (_home, method, params) => {
    if (method === 'luma.connect.answer' && card.status === 'open') card = { ...card, status: params.answer }
    return card
  })
})
afterEach(cleanup)

it('connects at one press, then says so once', async () => {
  render(line())
  await screen.findByText('查找、阅读和发送邮件')
  await press('连接')
  expect(mocks.connect).toHaveBeenCalledWith(expect.objectContaining({ key: 'gmail' }))
  await now({ entry: { state: 'waiting' } })
  expect(screen.getByRole('status').textContent).toContain('请在浏览器中完成授权')
  await now({ entry: { state: 'on', linked: true } })
  await waitFor(() => expect(screen.getByText('已连接 Gmail')).toBeTruthy())
  await now({})
  expect(answers()).toEqual([{ id: '0123456789', answer: 'done', pressed: true }])
  expect(screen.queryByRole('button', { name: '连接' })).toBeNull()
})

it.each(['取消', '失败'])('does not call it the owner’s press when connected elsewhere after %s', async (how) => {
  render(line())
  await screen.findByText('Gmail')
  await press('连接')
  await now({ entry: how === '取消' ? { state: 'waiting' } : { state: 'failed', error: 'x' } })
  if (how === '取消') await press('取消')
  await now({ entry: { state: 'on', linked: true } })
  expect(answers()).toEqual([{ id: '0123456789', answer: 'done' }])
})

it('is done by itself when the app was connected elsewhere', async () => {
  mocks.state.entry = { state: 'on', linked: true }
  render(line())
  await waitFor(() => expect(answers()).toEqual([{ id: '0123456789', answer: 'done' }]))
})

it('says why it failed and may be tried again, or left', async () => {
  mocks.state.entry = { state: 'failed', error: '未获得授权，已取消连接。' }
  render(line())
  expect((await screen.findByRole('alert')).textContent).toBe('连接失败。未获得授权，已取消连接。')
  await press('重试')
  expect(mocks.connect).toHaveBeenCalledOnce()
  await press('暂不')
  expect(screen.getByText('暂不连接 Gmail')).toBeTruthy()
})

it.each([
  ['done', '已连接 Gmail'],
  ['declined', '暂不连接 Gmail'],
  ['replaced', 'Gmail：请使用较新的连接卡片']
] as const)('opened again, a card that is %s is one line with nothing to press', async (status, words) => {
  card = { ...card, status }
  render(line())
  expect(await screen.findByText(words)).toBeTruthy()
  expect(screen.queryAllByRole('button')).toEqual([])
  expect(answers()).toEqual([])
})

it('stops asking once a newer card is shown beside it', async () => {
  render(line())
  await screen.findByRole('button', { name: '连接' })
  card = { ...card, status: 'replaced' }
  await act(async () => void render(line('abcdef0123')))
  await waitFor(() => expect(screen.queryAllByRole('button')).toEqual([]))
})
