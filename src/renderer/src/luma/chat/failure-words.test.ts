// @vitest-environment happy-dom
import { afterEach, expect, it } from 'vitest'
import type { AgentSessionFailureFact } from '../../../../shared/agent-session/failures/agent-session-failure'
import { notePicksNetwork } from '../state/edition'
import { BUSY, canTryRawAgain, failedTurnWords, humanFailure, NO_LINE, noKeyWords } from './failure-words'

afterEach(() => localStorage.clear())
const offline = { kind: 'providerUnavailable' } as AgentSessionFailureFact

it('not getting through: the owner’s own copy speaks of its proxy, a package for others of its settings', () => {
  expect(humanFailure(offline)).toContain('代理软件')
  expect(failedTurnWords('fetch failed')).toContain('代理软件')
  expect(failedTurnWords('代理没有打开，请先启动 v2rayN')).toContain('v2rayN')
  notePicksNetwork(true)
  for (const words of [humanFailure(offline), failedTurnWords('fetch failed'), failedTurnWords('代理连不上，请检查设置里的代理地址')]) {
    expect(words).toBe(NO_LINE)
  }
  expect(canTryRawAgain('ECONNREFUSED')).toBe(true)
  // Anything else is said as before.
  expect(failedTurnWords('401 unauthorized')).toContain('密钥已失效')
})

it('names the service that has no key, and keeps the way to 「连接」', () => {
  const missing = (text: string): string | null =>
    humanFailure({ kind: 'notSignedIn', detail: { text, audience: 'person' } } as AgentSessionFailureFact)
  expect(missing('llm-deepseek: no API key for provider route "deepseek-official"; store it')).toBe('DeepSeek 未填写密钥，请在「连接」中填写。')
  expect(missing('llm-pi-ai: no credential for provider route "siliconflow"; its profile')).toBe('硅基流动未填写密钥，请在「连接」中填写。')
  expect(noKeyWords('custom-1', '我的服务')).toBe('「我的服务」未填写密钥，请在「连接」中填写。')
  expect(missing('401: {"message":"Invalid API key"}')).toContain('密钥已失效')
  expect(humanFailure({ kind: 'notSignedIn' } as AgentSessionFailureFact)).toContain('登录已过期')
})

it('too many calls at once is a busy service, not a used-up allowance', () => {
  // As DSH says it once its retries are over.
  expect(failedTurnWords('429: {"message":"Too many requests","type":"rate_limit_error","code":"model_cooldown"}')).toBe(BUSY)
  for (const raw of ['HTTP 429', 'rate_limit_error', 'model_cooldown', 'Rate limit reached for requests']) {
    expect(failedTurnWords(raw)).toBe('模型服务繁忙，请稍后重试或更换模型。')
  }
  for (const raw of [
    '429: {"message":"You exceeded your current quota, please check your plan and billing details.","code":"insufficient_quota"}',
    'usage_limit_reached',
    'You have hit your usage limit',
    '429 本月额度已用尽'
  ]) {
    expect(failedTurnWords(raw)).toBe('额度已用完，请稍后重试或切换账号。')
  }
  expect(failedTurnWords('429 余额不足')).toBe('余额不足，请充值后重试。')
})
