// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { AgentSessionModelOption } from '../../../../shared/agent-session/options/model-catalog/agent-session-model-option'
import type { LumaModelService } from '../../../../shared/luma/luma-contract'
import { describeDshSelection, groupDshModels } from '../backend/dsh-model-groups'

const mocks = vi.hoisted(() => ({
  deepseekSaved: true,
  services: [] as LumaModelService[],
  dshModels: [] as AgentSessionModelOption[],
  codexModels: [] as AgentSessionModelOption[],
  showLumaPage: vi.fn()
}))

vi.mock('../backend/luma-calls', () => ({
  KEYS_CHANGED: 'luma:keys-changed',
  lumaKeys: { list: async () => [{ provider: 'deepseek', saved: mocks.deepseekSaved }] },
  lumaServices: { list: async () => mocks.services }
}))
vi.mock('../backend/models', () => ({
  useLumaModels: (agent: string | null) => (agent === 'dsh' ? mocks.dshModels : agent === 'codex' ? mocks.codexModels : [])
}))
vi.mock('../state/view', () => ({
  showLumaPage: mocks.showLumaPage
}))
vi.mock('./LumaBrand', () => ({
  LumaBrand: ({ agent }: { agent: string }) => <span data-testid={`brand-${agent}`} />
}))

const { BotModel } = await import('./BotModel')

const accounts = {
  codex: { state: 'out' as const, who: null, resetsAt: null },
  antigravity: { state: 'out' as const, who: null, resetsAt: null },
  setCodex: () => {},
  recheck: () => {}
}

const siliconflowService: LumaModelService = {
  id: 'siliconflow',
  name: '硅基流动',
  baseUrl: 'https://api.siliconflow.cn/v1',
  models: [{ id: 'zai-org/GLM-5.3-Flash', name: 'GLM-5.3-Flash' }],
  hasKey: true
}

const zhipuService: LumaModelService = {
  id: 'zhipu',
  name: '智谱',
  baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
  models: [{ id: 'glm-4.5', name: 'GLM-4.5' }],
  hasKey: true
}

beforeEach(() => {
  mocks.deepseekSaved = true
  mocks.services = [siliconflowService, zhipuService]
  mocks.dshModels = [
    { id: '["deepseek-official","deepseek-v4-pro"]', label: 'DeepSeek-V4-Pro', isDefault: true, efforts: [] },
    { id: '["siliconflow","zai-org/GLM-5.3-Flash"]', label: 'GLM-5.3-Flash', isDefault: false, efforts: [] }
  ]
  mocks.showLumaPage.mockReset()
})

afterEach(() => {
  cleanup()
})

describe('dsh-model-groups helpers', () => {
  it('groups DSH models by provider without putting third-party models under DeepSeek', () => {
    const grouped = groupDshModels(mocks.dshModels, mocks.services)
    expect(grouped.deepseekModels).toEqual([
      { id: '["deepseek-official","deepseek-v4-pro"]', label: 'V4 Pro' }
    ])
    expect(grouped.serviceGroups.map((g) => g.name)).toEqual(['硅基流动', '智谱'])
    expect(grouped.serviceGroups[0]?.models).toEqual([
      { id: '["siliconflow","zai-org/GLM-5.3-Flash"]', label: 'GLM-5.3-Flash' }
    ])
    expect(grouped.serviceGroups[1]?.models).toEqual([
      { id: '["zhipu","glm-4.5"]', label: 'GLM-4.5' }
    ])
  })

  it('formats selected model as "服务名 模型名" and flags removed services as unavailable', () => {
    expect(
      describeDshSelection(
        '["siliconflow","zai-org/GLM-5.3-Flash"]',
        mocks.dshModels,
        [siliconflowService],
        false
      )
    ).toEqual({
      shown: '硅基流动 GLM-5.3-Flash',
      name: 'GLM-5.3-Flash',
      warning: null,
      isDeepSeek: false,
      unavailable: false
    })

    // Service removed -> model is marked unavailable without throwing
    expect(
      describeDshSelection('["siliconflow","zai-org/GLM-5.3-Flash"]', [], [], true)
    ).toEqual({
      shown: 'GLM-5.3-Flash',
      name: 'GLM-5.3-Flash',
      warning: '模型不可用',
      isDeepSeek: false,
      unavailable: true
    })
  })
})

const show = async (props: Partial<React.ComponentProps<typeof BotModel>>): Promise<ReturnType<typeof vi.fn>> => {
  const onPick = vi.fn()
  render(
    <TooltipProvider>
      <BotModel choices={['dsh']} accounts={accounts} agent="dsh" model={undefined} onPick={onPick} {...props} />
    </TooltipProvider>
  )
  await act(async () => {})
  return onPick
}
const open = (name: RegExp): void => void fireEvent.click(screen.getByRole('button', { name }))
const tabs = (): (string | null)[] => screen.getAllByRole('tab').map((tab) => tab.getAttribute('aria-label'))
const options = (): (string | null)[] => screen.getAllByRole('option').map((row) => row.textContent)
const search = (words: string): void => void fireEvent.change(screen.getByPlaceholderText('搜索模型'), { target: { value: words } })

describe('one picker for accounts and services', () => {
  it('lists each service by the name it was given, beside the accounts', async () => {
    const onPick = await show({ model: '["siliconflow","zai-org/GLM-5.3-Flash"]' })
    expect(screen.queryByTestId('brand-dsh')).toBeNull()
    open(/模型：硅基流动 GLM-5\.3-Flash/)
    expect(tabs()).toEqual(['DeepSeek', '硅基流动', '智谱'])
    expect(options()).toEqual(['GLM-5.3-Flash'])
    expect(screen.getByRole('option').getAttribute('aria-current')).toBe('true')
    fireEvent.click(screen.getByRole('option'))
    expect(onPick).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('tab', { name: 'DeepSeek' }))
    expect(options()).toEqual(['自动', 'V4 Pro'])
    fireEvent.click(screen.getByRole('tab', { name: '智谱' }))
    fireEvent.click(screen.getByRole('option', { name: 'GLM-4.5' }))
    expect(onPick).toHaveBeenCalledWith('dsh', '["zhipu","glm-4.5"]')
  })

  it('finds a model of any place, by its name or the name of the place', async () => {
    const onPick = await show({})
    open(/模型：DeepSeek 自动/)
    search('glm')
    expect(options()).toEqual(['GLM-5.3-Flash', 'GLM-4.5'])
    expect(screen.queryByRole('tab')).toBeNull()
    search('硅基')
    expect(options()).toEqual(['GLM-5.3-Flash'])
    fireEvent.keyDown(screen.getByPlaceholderText('搜索模型'), { key: 'Enter' })
    expect(onPick).toHaveBeenCalledWith('dsh', '["siliconflow","zai-org/GLM-5.3-Flash"]')
    search('没有这个')
    expect(screen.getByText('没有找到模型')).toBeTruthy()
  })

  it('takes the owner to 「连接」 from an account that is not connected', async () => {
    mocks.deepseekSaved = false
    mocks.services = [siliconflowService]
    mocks.dshModels = []
    const onPick = await show({ choices: ['codex', 'dsh'] })
    open(/模型：硅基流动 自动/)
    expect(tabs()).toEqual(['硅基流动', 'ChatGPT：未登录，前往连接', 'DeepSeek：未填写密钥，前往连接'])
    expect(options()).toEqual(['GLM-5.3-Flash'])
    fireEvent.click(screen.getByRole('tab', { name: /^ChatGPT/ }))
    expect(mocks.showLumaPage).toHaveBeenCalledWith({ kind: 'links', tab: 'accounts' })
    expect(onPick).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('opens at the service in use though another account is listed first', async () => {
    mocks.deepseekSaved = false
    await show({ choices: ['codex', 'dsh'], accounts: { ...accounts, codex: { state: 'in', who: null, resetsAt: null } } })
    open(/模型：硅基流动 自动/)
    expect(screen.getByRole('tab', { selected: true }).getAttribute('aria-label')).toBe('硅基流动')
  })

  it('says so when the service picked is gone, and another can be picked', async () => {
    mocks.services = [zhipuService]
    mocks.dshModels = mocks.dshModels.slice(0, 1)
    const onPick = await show({ model: '["siliconflow","zai-org/GLM-5.3-Flash"]' })
    open(/模型：GLM-5\.3-Flash，模型不可用/)
    expect(screen.getByText('GLM-5.3-Flash：模型不可用')).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: '智谱' }))
    fireEvent.click(screen.getByRole('option', { name: 'GLM-4.5' }))
    expect(onPick).toHaveBeenCalledWith('dsh', '["zhipu","glm-4.5"]')
  })

  it('moves between places by the arrow keys, without moving in the list', async () => {
    await show({})
    open(/模型/)
    const [first, second, last] = screen.getAllByRole('tab')
    first!.focus()
    fireEvent.keyDown(first!, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(second)
    fireEvent.keyDown(second!, { key: 'ArrowUp' })
    fireEvent.keyDown(first!, { key: 'ArrowUp' })
    expect(document.activeElement).toBe(last)
  })

  it('sets the level weakest first, and back to 自动', async () => {
    mocks.dshModels = [{ id: '["deepseek-official","deepseek-v4-pro"]', label: 'DeepSeek-V4-Pro', isDefault: true, efforts: ['max', 'low', 'high'].map((value) => ({ value, label: value })) }]
    const onEffort = vi.fn()
    await show({ effort: 'low', onEffort })
    open(/模型：DeepSeek 自动，思考强度：低/)
    const slider = screen.getByRole('slider', { name: '思考强度' })
    fireEvent.keyDown(slider, { key: 'ArrowRight' })
    await act(async () => {})
    fireEvent.keyDown(slider, { key: 'Home' })
    await act(async () => {})
    expect(onEffort.mock.calls).toEqual([['high'], [undefined]])
  })
})
