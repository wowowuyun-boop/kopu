import { expect, it } from 'vitest'
import { modelName } from './model-name'

it('calls a model by its name without saying the account again, and leaves other names as they are', () => {
  expect(modelName('dsh', '["deepseek-official","deepseek-v4-pro"]')).toBe('V4 Pro')
  expect(modelName('dsh', 'x', 'DeepSeek-V4.1-Flash')).toBe('V4.1 Flash')
  expect(modelName('codex', 'gpt-6.1-sol', 'GPT-6.1-Sol')).toBe('GPT-6.1 Sol')
  expect(['gpt-6.1-sol', '[]', '3'].map((id) => modelName('codex', id))).toEqual(['gpt-6.1-sol', '[]', '3'])
})
