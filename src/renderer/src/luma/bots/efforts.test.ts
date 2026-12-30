import { expect, it } from 'vitest'
import type { AgentSessionModelOption } from '../../../../shared/agent-session/options/model-catalog/agent-session-model-option'
import { effortAfter, effortsOf } from './efforts'

const model = (id: string, efforts: string[], over: Partial<AgentSessionModelOption> = {}): AgentSessionModelOption => ({
  id,
  label: id,
  isDefault: false,
  efforts: efforts.map((value) => ({ value, label: value })),
  ...over
})
const models = [
  model('pro', ['off', 'low', 'high', 'max'], { isDefault: true }),
  model('flash', ['low', 'medium']),
  model('service', []),
  model('asking', [], { effortsKnown: false })
]

it('names every level apart, and leaves the provider default to 自动', () => {
  const all = ['none', 'off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra', 'default']
  expect(effortsOf([model('m', all, { chatEfforts: [{ value: 'persistent', label: 'Persistent' }] })], 'm', 'xhigh')).toMatchObject({
    choices: ['无', '关', '最低', '低', '中', '高', '极高', '最高', '极致', '持续'].map((words) => ({ words })),
    shown: '极高'
  })
  expect(effortsOf([model('m', ['brisk'])], 'm', undefined).choices).toEqual([{ value: 'brisk', words: 'brisk' }])
})

it('names a level by what the service is sent for it', () => {
  const flash = '["siliconflow","deepseek-ai/DeepSeek-V4.1-Flash"]'
  const levels = ['default', 'minimal', 'low', 'medium', 'high', 'max']
  expect(effortsOf([model(flash, levels)], flash, 'minimal')).toEqual({
    choices: [
      { value: 'minimal', words: '无' },
      { value: 'low', words: '低' },
      { value: 'medium', words: '中' },
      { value: 'high', words: '高' },
      { value: 'max', words: '最高' }
    ],
    value: 'minimal',
    shown: '无'
  })
})

it('offers only what the model has', () => {
  expect(effortsOf(models, undefined, 'high')).toMatchObject({ value: 'high', shown: '高' })
  expect(effortsOf(models, 'flash', 'high')).toMatchObject({ value: '', shown: '自动' })
  expect(effortsOf(models, 'service', 'high').choices).toEqual([])
  expect(effortsOf(models, 'gone', 'high').choices).toEqual([])
})

it('keeps a saved level readable until the model has answered', () => {
  expect(effortsOf([], 'pro', 'high').shown).toBe('高')
  expect(effortsOf(models, 'asking', 'high').shown).toBe('高')
  expect(effortsOf([], 'pro', undefined).choices).toEqual([])
})

it('carries a level to another model only when that one has it', () => {
  const now = { agent: 'dsh', effort: 'low' }
  expect(effortAfter(models, now, { agent: 'dsh', model: 'flash' })).toBe('low')
  expect(effortAfter(models, { ...now, effort: 'max' }, { agent: 'dsh', model: 'flash' })).toBeUndefined()
  expect(effortAfter(models, now, { agent: 'dsh', model: 'service' })).toBeUndefined()
  expect(effortAfter(models, now, { agent: 'dsh', model: undefined })).toBeUndefined()
  expect(effortAfter(models, now, { agent: 'codex', model: 'flash' })).toBeUndefined()
})
