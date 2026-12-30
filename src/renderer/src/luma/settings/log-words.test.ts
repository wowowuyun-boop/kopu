import { expect, it } from 'vitest'
import { logLines, logWords } from './log-words'

it('says each thing the log keeps in plain words', () => {
  expect(logWords({ event: 'startup', ms: 2152, version: '0.1.0-test1', os: 'win32 10.0 x64' })).toBe('启动耗时 2.2 秒，版本 0.1.0-test1，win32 10.0 x64')
  expect(logWords({ event: 'turn', provider: 'dsh', model: 'automatic', state: 'success', firstMs: 800, ms: 4000, tokens: 16 })).toBe('DeepSeek回复：已完成，0.8 秒首次响应，总耗时 4.0 秒，16 token')
  expect(logWords({ event: 'turn', provider: 'codex', model: 'gpt-5', state: 'failure', firstMs: null, ms: null, reason: 'usageLimitReached' })).toBe('ChatGPT回复：失败，模型 gpt-5，原因 usageLimitReached')
  expect(logWords({ event: 'tool', tool: 'command', state: 'failed', times: 2 })).toBe('运行命令 2 次，失败')
  expect(logWords({ event: 'approval', state: 'resolved', answer: 'reject_once', choice: 2 })).toBe('权限确认，已回答，已选择「拒绝」')
  expect(logWords({ event: 'question', state: 'resolved', choice: 3 })).toBe('提问，已回答，已选择第 3 个')
  expect(logWords({ event: 'feature', step: 'timers' })).toBe('打开定时任务')
  expect(logWords({ event: 'error', step: 'page', error: 'TypeError', code: 'unknown' })).toBe('界面出错，TypeError')
  expect(logWords({ event: 'sign-in', provider: 'antigravity', step: 'after-link', state: 'failed', exitCode: 1, detail: 'invalid_grant' })).toBe('Antigravity登录失败，退出码 1，原因：invalid_grant')
  expect(logLines('{"event":"feature","step":"chat"}\n{"event":"feature","step":"me"}')).toEqual(['打开我', '打开对话'])
})
