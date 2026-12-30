// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Bot } from '../../../../shared/bot-types'
import type { NativeChatHarnessSwitchControl } from '@/components/native-chat/session/options/structured/use-native-chat-harness-switch'
import { TooltipProvider } from '@/components/ui/tooltip'
import { NativeChatComposerActions } from '@/components/native-chat/composer/controls/NativeChatComposerActions'
import { NativeChatComposerModelContext } from '@/components/native-chat/native-chat-room-context'

const PRO = '["deepseek-official","deepseek-v4-pro"]'
const FLASH = '["deepseek-official","deepseek-v4.1-flash"]'
const GLM = '["siliconflow","zai-org/GLM-5.3-Flash"]'
const mocks = vi.hoisted(() => ({ save: vi.fn(), toast: Object.assign(vi.fn(), { error: vi.fn() }) }))

vi.mock('sonner', () => ({ toast: mocks.toast }))
vi.mock('@/components/bots/use-bot-agent-choices', () => ({ useBotAgentMenu: () => ({ choices: ['codex', 'dsh'] }) }))
vi.mock('../backend/accounts', () => ({
  useLumaAccounts: () => ({ codex: { state: 'in' }, antigravity: { state: 'out' } }),
  lumaAgentName: (agent: string) => (agent === 'dsh' ? 'DeepSeek' : 'ChatGPT')
}))
vi.mock('../backend/luma-calls', () => ({
  KEYS_CHANGED: 'luma:keys-changed',
  lumaKeys: { list: async () => [{ provider: 'deepseek', saved: true }] },
  lumaServices: {
    list: async () => [
      { id: 'siliconflow', name: '硅基流动', baseUrl: '', hasKey: true, models: [{ id: 'zai-org/GLM-5.3-Flash', name: 'GLM-5.3-Flash' }] }
    ]
  }
}))
vi.mock('../backend/models', () => {
  const levels = (...values: string[]) => values.map((value) => ({ value, label: value }))
  const dsh = [
    { id: '["deepseek-official","deepseek-v4-pro"]', label: 'DeepSeek-V4-Pro', isDefault: true, efforts: levels('low', 'high', 'max') },
    { id: '["deepseek-official","deepseek-v4.1-flash"]', label: 'DeepSeek-V4.1-Flash', isDefault: false, efforts: levels('low', 'high') },
    { id: '["siliconflow","zai-org/GLM-5.3-Flash"]', label: 'GLM-5.3-Flash', isDefault: false, efforts: [] }
  ]
  const codex = [{ id: 'gpt-6.1-sol', label: 'GPT-6.1-Sol', isDefault: true, efforts: [] }]
  return { useLumaModels: (agent: string | null) => (agent === 'dsh' ? dsh : agent === 'codex' ? codex : []) }
})
vi.mock('../state/view', () => ({ showLumaPage: vi.fn() }))
vi.mock('./bot-actions', () => ({ saveLumaBot: mocks.save, lumaErrorWords: () => '保存失败', lumaError: vi.fn() }))

const { BoxModel } = await import('./BoxModel')

let seq = 0
const botOn = (model: string | undefined, effort?: string, agent = 'dsh'): Bot =>
  ({
    id: `bot-${(seq += 1)}`,
    hostId: 'local',
    name: '账本',
    agent,
    launch: { ...(model ? { model } : {}), ...(effort ? { options: { effort } } : {}) }
  }) as unknown as Bot
type Pending = NativeChatHarnessSwitchControl['pendingSwitch']
const switchTo = vi.fn<NativeChatHarnessSwitchControl['switchTo']>()
const setOption = vi.fn(async (_id: string, _value: string) => {})
const show = async (bot: Bot, working = false, pendingSwitch: Pending = null): Promise<void> => {
  const switcher = { activeAgent: 'dsh', pendingSwitch, selectedAgent: pendingSwitch?.agent ?? 'dsh', switching: false, switchTo }
  render(
    <TooltipProvider>
      <BoxModel bot={bot} chatAgent="dsh" switcher={switcher} options={[]} setOption={setOption} working={working} />
    </TooltipProvider>
  )
  await act(async () => {})
}
const trigger = (): HTMLElement => screen.getByRole('button', { name: /^模型/ })
const pick = async (item: string, place?: string): Promise<void> => {
  if (!screen.queryByRole('dialog')) {
    fireEvent.click(trigger())
  }
  if (place) {
    fireEvent.click(screen.getByRole('tab', { name: place }))
  }
  fireEvent.click(screen.getByRole('option', { name: item }))
  await act(async () => {})
}

beforeEach(() => {
  mocks.save.mockReset().mockResolvedValue(undefined)
  mocks.toast.mockReset()
  mocks.toast.error.mockReset()
  switchTo.mockReset().mockResolvedValue(true)
  setOption.mockClear()
})
afterEach(cleanup)

it('is one button with the model and its level, and the whole of it when pointed at', async () => {
  await show(botOn(FLASH, 'high'))
  expect(trigger().textContent).toBe('DeepSeek V4.1 Flash高')
  expect(trigger().title).toBe('模型：DeepSeek V4.1 Flash，思考强度：高')
  expect(screen.getAllByRole('button')).toHaveLength(1)
  cleanup()
  await show(botOn(undefined))
  expect(trigger().textContent).toBe('DeepSeek 自动')
  expect(trigger().querySelector('.lm-maker')).toBeTruthy()
})

it('has no level for a service that is not sent one', async () => {
  await show(botOn(GLM))
  expect(trigger().textContent).toBe('硅GLM-5.3-Flash')
  expect(trigger().title).toBe('模型：硅基流动 GLM-5.3-Flash')
  fireEvent.click(trigger())
  expect(screen.queryByRole('slider')).toBeNull()
})

it('saves the Bot itself, keeping a level the next model has', async () => {
  await show(botOn(PRO, 'high'))
  await pick('V4.1 Flash')
  expect(setOption.mock.calls).toEqual([['model', FLASH], ['effort', 'high']])
  expect(mocks.save.mock.calls[0]?.[1]).toMatchObject({ agent: 'dsh', launch: { model: FLASH, options: { effort: 'high' } } })
  expect(mocks.toast).not.toHaveBeenCalled()
})

it('goes back to 自动 when the next model lacks the level', async () => {
  await show(botOn(PRO, 'max'))
  await pick('V4.1 Flash')
  expect(mocks.save.mock.calls[0]?.[1].launch).toEqual({ model: FLASH })
})

it('says when a change made during a task counts', async () => {
  await show(botOn(PRO), true)
  fireEvent.click(trigger())
  fireEvent.keyDown(screen.getByRole('slider', { name: '思考强度' }), { key: 'End' })
  await act(async () => {})
  expect(mocks.save.mock.calls[0]?.[1].launch).toEqual({ model: PRO, options: { effort: 'max' } })
  expect(mocks.toast).toHaveBeenCalledWith('新设置将在当前任务完成后生效。')
})

const pickCodex = (): Promise<void> => pick('自动', 'ChatGPT')

it('moves this chat to another account with its next message, and leaves the Bot to that', async () => {
  await show(botOn(PRO, 'high'), true)
  await pickCodex()
  expect(switchTo).toHaveBeenCalledWith('codex', {})
  expect(mocks.save).not.toHaveBeenCalled()
  expect(mocks.toast).toHaveBeenCalledWith('新设置将在当前任务完成后生效。')
})

it('says so when the chat could not be moved', async () => {
  switchTo.mockResolvedValue(false)
  await show(botOn(PRO))
  await pickCodex()
  expect(mocks.toast.error).toHaveBeenCalledWith('切换失败，当前对话继续使用DeepSeek。')
  expect(screen.getByTitle('模型：DeepSeek V4 Pro')).toBeTruthy()
})

it('shows what the next message runs on, not what the Bot is set to', async () => {
  await show(botOn(undefined, undefined, 'codex'), false, { agent: 'dsh', model: GLM })
  expect(screen.getByTitle('模型：硅基流动 GLM-5.3-Flash')).toBeTruthy()
})

it('tells of a change that was not saved', async () => {
  mocks.save.mockRejectedValue(new Error('no'))
  vi.spyOn(console, 'error').mockImplementation(() => {})
  await show(botOn(PRO))
  await pick('V4.1 Flash')
  expect(mocks.toast.error).toHaveBeenCalledWith('「账本」保存失败：保存失败')
})

it('stands in the place the message box keeps for its model, before the send button', () => {
  const nothing = (): void => {}
  render(
    <TooltipProvider>
      <NativeChatComposerModelContext value={<i data-testid="own" />}>
        <NativeChatComposerActions
          attachDisabled={false}
          dictationDisabled={false}
          sendDisabled={false}
          isWorking={false}
          isDictating={false}
          isDictationHoldMode={false}
          onAttach={nothing}
          onDictationToggle={nothing}
          onDictationHoldStart={nothing}
          onDictationHoldEnd={nothing}
          onSend={nothing}
          sessionOptionsSurface={null}
          sessionOptionsSnapshot={[]}
        />
      </NativeChatComposerModelContext>
    </TooltipProvider>
  )
  const own = screen.getByTestId('own')
  expect(own.closest('[data-composer-control]')?.getAttribute('data-composer-control')).toBe('model')
  const send = screen.getByRole('button', { name: 'Send' })
  expect(own.compareDocumentPosition(send) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})
