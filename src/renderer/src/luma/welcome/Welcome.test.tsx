// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Bot } from '../../../../shared/bot-types'

const mocks = vi.hoisted(() => ({
  pages: 'show' as 'show' | 'break',
  first: 'yes' as 'no' | 'yes' | 'rehearsal',
  stop: vi.fn(async () => {}),
  grow: vi.fn(async () => {}),
  network: { available: true, value: 'direct' },
  updateBot: vi.fn(async (bot: object, change: object) => ({ ...bot, ...change })),
  keys: [{ saved: false }] as { provider?: string; saved: boolean }[],
  services: [] as { id: string; name: string; baseUrl: string; models: { id: string; name: string }[]; hasKey: boolean }[]
}))
vi.mock('@/lib/bot-catalog', () => ({ updateBot: mocks.updateBot }))
vi.mock('../backend/luma-calls', () => ({
  call: async (method: string) => (method === 'luma.network' ? mocks.network : {}),
  KEYS_CHANGED: 'luma:keys-changed',
  lumaKeys: { list: async () => mocks.keys },
  lumaServices: { list: async () => mocks.services }
}))
vi.mock('../bots/bot-actions', () => ({ lumaError: vi.fn(), readLumaPurpose: async () => '' }))
vi.mock('../bots/LumaAvatar', () => ({ LumaAvatar: () => null }))
vi.mock('../place/use-place', () => ({ useLumaPlace: () => ({ place: { path: 'C:\\Users\\a\\Documents\\Lumako', name: 'Lumako' } }) }))
vi.mock('../pages/Accounts', () => ({
  Accounts: ({ onReady }: { onReady: (agent: string) => void }) => (
    <>
      <input aria-label="密钥" />
      <button onClick={() => onReady('dsh')}>存密钥</button>
      <button onClick={() => onReady('codex')}>登录</button>
    </>
  )
}))
vi.mock('../first-run/FirstRun', async () => ({
  FirstRun: function FirstRun({ rehearsal, onDone }: { rehearsal: boolean; onDone: () => void }): React.JSX.Element {
    if (mocks.pages === 'break') {
      throw new Error('no picture')
    }
    return <button onClick={onDone}>{rehearsal ? '试看' : '第一次'}</button>
  }
}))
const { Welcome } = await import('./Welcome')
const { ModelCard, useModelNeed } = await import('./ModelCard')
const { LumaBlank } = await import('../chat/LumaBlank')
const { folderWords, greeted, greets } = await import('./greeting')
const { notePicksNetwork, picksNetwork } = await import('../state/edition')

const bot = { id: 'b1', hostId: 'local', name: 'Lumako', agent: 'dsh' } as unknown as Bot
beforeEach(() => {
  greeted()
  notePicksNetwork(false)
  localStorage.clear()
  mocks.pages = 'show'
  mocks.first = 'yes'
  mocks.stop.mockClear()
  mocks.grow.mockClear()
  Reflect.set(window, 'api', { lumaOpening: { first: async () => mocks.first, stop: mocks.stop, grow: mocks.grow } })
  mocks.keys = [{ saved: false }]
  mocks.services = []
  mocks.network = { available: true, value: 'direct' }
  mocks.updateBot.mockClear()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})
const start = async (): Promise<string> => {
  const { container } = render(<Welcome bot={bot} page="chat" />)
  await act(async () => {})
  return container.innerHTML
}

describe('the first start', () => {
  it('shows the first pages until they are done, and has the Bot speak first', async () => {
    await start()
    fireEvent.click(await screen.findByText('第一次'))
    expect(screen.queryByText('第一次')).toBeNull()
    expect(greets('b1')).toBe(true)
    // Once: not again on the next start.
    greeted()
    cleanup()
    mocks.first = 'no'
    expect(await start()).toBe('')
    expect(greets('b1')).toBe(false)
  })
  it('brings up the whole window when the pages break', async () => {
    mocks.pages = 'break'
    await start()
    await vi.waitFor(() => expect(mocks.grow).toHaveBeenCalledOnce())
    expect(mocks.stop).toHaveBeenCalledOnce()
    expect(document.body.textContent).toBe('')
  })
  it('is nothing for whoever had Lumako before, or when the main process does not answer', async () => {
    mocks.first = 'no'
    expect(await start()).toBe('')
    cleanup()
    Reflect.set(window, 'api', {})
    expect(await start()).toBe('')
  })
  it('is not for the owner’s own copy, unless asked for to look at', async () => {
    mocks.network = { available: false, value: '' }
    mocks.first = 'no'
    expect(await start()).toBe('')
    expect([greets('b1'), picksNetwork()]).toEqual([false, false])
    cleanup()
    mocks.first = 'rehearsal'
    await start()
    expect(await screen.findByText('试看')).toBeTruthy()
  })
})

it('the first line: its name now, three examples that only fill the box, gone after the first message', async () => {
  await start()
  const onExample = vi.fn()
  render(<LumaBlank bot={{ ...bot, name: '小蓝' }} state="empty" onExample={onExample} />)
  expect(screen.getByRole('heading').textContent).toBe('我是 小蓝。请输入任务要求。')
  expect(screen.getByText('生成的文件保存在「文档 › Lumako」中。')).toBeTruthy()
  expect([folderWords('E:\\资料\\工作'), folderWords('D:\\Lumako')]).toEqual(['资料 › 工作', 'Lumako'])
  screen.getAllByRole('button').forEach((button) => fireEvent.click(button))
  expect(onExample.mock.calls).toEqual([['查一下同类产品，做张对比表'], ['看看我的下载文件夹，说说怎么整理'], ['建一个专门写方案的 Bot']])
  act(greeted)
  expect(screen.queryAllByRole('button')).toHaveLength(0)
})

describe('a model of their own', () => {
  function Chat({ of = bot }: { of?: Bot }): React.JSX.Element {
    const need = useModelNeed(of)
    return <>{need.needed ? <ModelCard need={need} /> : <p>没有卡</p>}<button onClick={need.point}>发送</button></>
  }
  const chat = async (of?: Bot): Promise<void> => {
    render(<Chat {...(of ? { of } : {})} />)
    await act(async () => {})
  }
  it('is no longer asked for when the first pages put a key in', async () => {
    notePicksNetwork(true)
    await chat()
    expect(screen.getByText('连接模型')).toBeTruthy()
    mocks.keys = [{ provider: 'deepseek', saved: true }] as typeof mocks.keys
    await act(async () => void window.dispatchEvent(new Event('luma:keys-changed')))
    expect(screen.getByText('没有卡')).toBeTruthy()
  })
  it('is asked for in a card, which sending points to, and which goes once a key is in', async () => {
    notePicksNetwork(true)
    await chat()
    expect(screen.getByText('连接模型')).toBeTruthy()
    fireEvent.click(screen.getByText('发送'))
    await act(async () => new Promise((resolve) => setTimeout(resolve, 5)))
    expect(document.activeElement).toBe(screen.getByLabelText('密钥'))
    await act(async () => fireEvent.click(screen.getByText('存密钥')))
    expect(screen.getByText('没有卡')).toBeTruthy()
    expect(mocks.updateBot).not.toHaveBeenCalled()
  })
  it('an account puts this Bot on it', async () => {
    notePicksNetwork(true)
    await chat()
    await act(async () => fireEvent.click(screen.getByText('登录')))
    expect(mocks.updateBot).toHaveBeenCalledWith(bot, { agent: 'codex' })
  })
  it('is no longer asked for when a model service is saved', async () => {
    notePicksNetwork(true)
    await chat()
    expect(screen.getByText('连接模型')).toBeTruthy()
    mocks.services = [
      {
        id: 'siliconflow',
        name: '硅基流动',
        baseUrl: 'https://api.siliconflow.cn/v1',
        models: [{ id: 'zai-org/GLM-5.3-Flash', name: 'GLM-5.3-Flash' }],
        hasKey: true
      }
    ]
    await act(async () => void window.dispatchEvent(new Event('luma:keys-changed')))
    expect(screen.getByText('没有卡')).toBeTruthy()
  })
  it.each(['key', 'account', 'owner'])('is not asked for with a %s', async (why) => {
    notePicksNetwork(why !== 'owner')
    mocks.keys = [{ provider: 'deepseek', saved: why === 'key' }]
    await chat(why === 'account' ? { ...bot, agent: 'codex' } : bot)
    expect(screen.getByText('没有卡')).toBeTruthy()
  })
})
