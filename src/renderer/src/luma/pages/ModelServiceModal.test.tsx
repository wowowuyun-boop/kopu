// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LumaModelService } from '../../../../shared/luma/luma-contract'

const mocks = vi.hoisted(() => ({
  services: [] as LumaModelService[],
  probe: vi.fn(),
  save: vi.fn(),
  remove: vi.fn(),
  toastSuccess: vi.fn(),
  lumaError: vi.fn()
}))

vi.mock('sonner', () => ({
  toast: { success: mocks.toastSuccess, error: vi.fn() }
}))
vi.mock('@/runtime/hosts/installation/managed-runtime-install-status', () => ({
  readManagedRuntimeInstall: () => ({ kind: 'unknown' }),
  subscribeManagedRuntimeInstalls: () => () => {},
  observeManagedRuntimeInstall: () => () => {},
  installManagedRuntime: vi.fn(),
  cancelManagedRuntimeInstall: vi.fn()
}))
vi.mock('@/store', () => ({
  useAppStore: { getState: () => ({ clearLocalDetectedAgents: () => {}, ensureNativeDetectedAgents: vi.fn() }) }
}))
vi.mock('@/components/bots/use-bot-agent-choices', () => ({
  useBotAgentMenu: () => ({ model: { state: 'settled' }, choices: ['dsh'], defaultAgent: 'dsh' })
}))
vi.mock('@/components/provider-accounts/use-antigravity-chat-sign-in', () => ({
  useAntigravityChatSignInControls: () => ({
    signingIn: false,
    signInDisabled: false,
    url: null,
    alert: null,
    action: 'signIn',
    start: vi.fn()
  })
}))
vi.mock('../backend/accounts', async () => {
  const { lumaAgentName } = await import('../backend/agent-names')
  return {
    lumaAgentName,
    readyLumaAgent: () => 'dsh',
    useLumaAccounts: () => ({
      codex: { state: 'out', who: null, resetsAt: null },
      antigravity: { state: 'out', who: null, resetsAt: null },
      setCodex: () => {}
    })
  }
})
vi.mock('../backend/luma-calls', () => ({
  LUMA_HOME: { kind: 'local' },
  KEYS_CHANGED: 'luma:keys-changed',
  lumaKeys: { list: async () => [{ provider: 'deepseek', saved: false }], set: vi.fn() },
  lumaServices: {
    list: async () => mocks.services,
    probe: mocks.probe,
    save: mocks.save,
    remove: mocks.remove
  },
  call: async () => ({ available: true, value: 'direct' })
}))
vi.mock('../bots/bot-actions', () => ({
  lumaError: mocks.lumaError,
  lumaErrorWords: (e: unknown) => (e instanceof Error ? e.message : String(e))
}))
vi.mock('../bots/LumaBrand', () => ({ LumaBrand: () => null }))
vi.mock('../settings/LumaModelSelect', () => ({ LumaModelSelect: () => null }))
vi.mock('../state/usual-model', () => ({ useUsualModels: () => ({}), setUsualModel: vi.fn() }))

const { Accounts } = await import('./Accounts')
const { ModelServiceModal } = await import('./ModelServiceModal')
const { notePicksNetwork } = await import('../state/edition')

beforeEach(() => {
  vi.stubGlobal('api', { codexAccounts: { add: vi.fn(), cancelPendingLogin: vi.fn() } })
  notePicksNetwork(false)
  mocks.services = []
  mocks.probe.mockReset()
  mocks.save.mockReset()
  mocks.remove.mockReset()
  mocks.toastSuccess.mockReset()
  mocks.lumaError.mockReset()
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('model service management in Accounts', () => {
  it('adds a preset service by probing models, selecting them, saving, editing, and removing', async () => {
    const onReady = vi.fn()
    mocks.probe.mockResolvedValue([
      { id: 'zai-org/GLM-5.3-Flash', name: 'GLM-5.3-Flash' },
      { id: 'deepseek-ai/DeepSeek-V3', name: 'DeepSeek-V3' }
    ])
    const savedService: LumaModelService = {
      id: 'siliconflow',
      name: '硅基流动',
      baseUrl: 'https://api.siliconflow.cn/v1',
      models: [{ id: 'zai-org/GLM-5.3-Flash', name: 'GLM-5.3-Flash' }],
      hasKey: true
    }
    mocks.save.mockImplementation(async () => {
      mocks.services = [savedService]
      return mocks.services
    })
    mocks.remove.mockImplementation(async () => {
      mocks.services = []
      return []
    })

    render(<Accounts onReady={onReady} />)
    await act(async () => {})

    // Check product wording on main page: no forbidden technical words.
    expect(document.body.textContent).not.toMatch(/\b(API|endpoint|provider|OpenAI)\b/i)

    // Open Add Modal
    fireEvent.click(screen.getByRole('button', { name: '添加模型服务' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText('添加模型服务')).toBeTruthy()
    expect(dialog.textContent).not.toMatch(/\b(API|endpoint|provider|OpenAI)\b/i)

    // Fill key and fetch models
    const keyInput = within(dialog).getByLabelText('密钥')
    fireEvent.change(keyInput, { target: { value: 'sf-test-key' } })
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: '获取模型' }))
    })
    expect(mocks.probe).toHaveBeenCalledWith({
      baseUrl: 'https://api.siliconflow.cn/v1',
      key: 'sf-test-key'
    })

    // Select one model and save
    fireEvent.click(within(dialog).getByLabelText('GLM-5.3-Flash'))
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: '保存' }))
    })
    expect(mocks.save).toHaveBeenCalledWith({
      preset: 'siliconflow',
      name: '硅基流动',
      baseUrl: 'https://api.siliconflow.cn/v1',
      key: 'sf-test-key',
      models: [{ id: 'zai-org/GLM-5.3-Flash', name: 'GLM-5.3-Flash' }]
    })
    expect(onReady).toHaveBeenCalledWith('dsh')
    expect(screen.queryByRole('dialog')).toBeNull()

    // Added service row appears under DeepSeek with name, model count, edit and remove buttons
    const sfRow = within(screen.getByText('硅基流动').closest<HTMLElement>('.lm-set-row')!)
    expect(sfRow.getByText('已选 1 个模型')).toBeTruthy()

    // Edit existing service without re-entering key
    fireEvent.click(sfRow.getByRole('button', { name: '编辑' }))
    const editDialog = screen.getByRole('dialog')
    expect(within(editDialog).getByText('编辑模型服务')).toBeTruthy()
    expect((within(editDialog).getByLabelText('密钥') as HTMLInputElement).value).toBe('')
    await act(async () => {
      fireEvent.click(within(editDialog).getByRole('button', { name: '保存' }))
    })
    expect(mocks.save).toHaveBeenLastCalledWith({
      id: 'siliconflow',
      preset: 'siliconflow',
      name: '硅基流动',
      baseUrl: 'https://api.siliconflow.cn/v1',
      models: [{ id: 'zai-org/GLM-5.3-Flash', name: 'GLM-5.3-Flash' }]
    })

    // Remove service
    await act(async () => {
      fireEvent.click(sfRow.getByRole('button', { name: '移除' }))
    })
    expect(mocks.remove).toHaveBeenCalledWith('siliconflow')
    expect(screen.queryByText('硅基流动')).toBeNull()
  })

  it('shows allowed OpenAI compatibility hint for custom services and surfaces probe errors', async () => {
    mocks.probe.mockRejectedValueOnce(new Error('密钥无效，请检查是否复制完整。'))

    render(
      <ModelServiceModal
        existingIds={['siliconflow', 'zhipu', 'kimi', 'qwen']}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />
    )

    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText('兼容 OpenAI 接口的服务地址')).toBeTruthy()
    expect(dialog.textContent).not.toMatch(/\b(API|endpoint|provider)\b/i)

    fireEvent.change(within(dialog).getByLabelText('服务名称'), { target: { value: '本地网关' } })
    fireEvent.change(within(dialog).getByLabelText('服务地址'), {
      target: { value: 'http://127.0.0.1:20128/v1' }
    })
    fireEvent.change(within(dialog).getByLabelText('密钥'), { target: { value: 'bad-key' } })
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: '获取模型' }))
    })
    expect(within(dialog).getByRole('alert').textContent).toContain('密钥无效')
  })
})
