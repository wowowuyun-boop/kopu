import { expect, it } from 'vitest'
import { effectiveHandoverExecutionOptions } from './structured-agent-session-handover-dispatch'

const MODEL = '["siliconflow","deepseek-ai/DeepSeek-V4.1-Flash"]'

it('runs a message that moved the chat on the model the move saved, not on the agent’s own default', () => {
  const record = { providerSwitchedAtFence: 3, options: { model: MODEL } }
  const changedBy = { at: 1, via: 'settings' as const }
  const old = { fence: 2, options: { model: 'gpt-5.5' } }
  const target = { agent: 'dsh', options: { model: MODEL }, changedBy }
  expect(effectiveHandoverExecutionOptions(record, { ...old, targetSelection: target })).toEqual({ model: MODEL })
  expect(effectiveHandoverExecutionOptions(record, old)).toEqual({ model: MODEL })
  expect(effectiveHandoverExecutionOptions(record, { ...old, fence: 3 })).toEqual({ model: 'gpt-5.5' })
})
