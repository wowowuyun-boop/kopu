import { expect, it } from 'vitest'
import type { NativeChatMessage } from '../../../../shared/native-chat/native-chat-types'
import { agentSessionFailureFact, type AgentSessionProviderRetry } from '../../../../shared/agent-session/failures/agent-session-failure'
import { agentSessionFailureWords } from '../../../../shared/agent-session/failures/agent-session-failure-words'
import { projectStructuredAgentSessionMessages } from '../../../../shared/agent-session/view/structured-agent-session-message-projection'
import { doingElsewhere, doingWords } from './doing-words'

const doing = (name: string, input: object = {}): string =>
  doingWords([{ role: 'assistant', blocks: [{ type: 'tool-call', name, input }] } as unknown as NativeChatMessage])

it('says one of a few set lines, and never what is searched, read, opened or asked', () => {
  expect(doingWords([])).toBe('正在思考')
  expect([doing('web_fetch', { url: 'https://www.hario.com/a?token=abc' }), doing('browser_click')]).toEqual(Array(2).fill('正在查看网页'))
  expect([doing('web_search', { queries: ['露营咖啡壶'] }), doing('WebSearch', { query: '天气' })]).toEqual(Array(2).fill('正在搜索'))
  expect([doing('read', { file_path: 'C:\\me\\租房合同.txt' }), doing('glob', { pattern: 'C:/a/*.ts' }), doing('Skill')]).toEqual(Array(3).fill('正在查看资料'))
  expect([doing('write', { file_path: '/home/me/竞品.xlsx' }), doing('apply_patch', { patch: '*** Update File: a.md' })]).toEqual(Array(2).fill('正在编写内容'))
  expect([doing('generate_image'), doing('write', { file_path: 'C:\\p\\chat-scratch\\ab12\\card.html' })]).toEqual(Array(2).fill('正在生成内容'))
  const run = (command: string, description?: string): string => doing('pwsh', { command, description })
  expect(run("orca luma ask '小墨' '明天吃什么'")).toBe('正在询问其他 Bot')
  expect(run("orca luma recall '预算'")).toBe('正在查看资料')
  expect(run("orca orchestration reply --id msg_1 --body '好'")).toBe('正在回复')
  expect([run('node C:\\a\\b.mjs --key=abc', '核对各款价格'), doing('todo_write'), doing('task')]).toEqual(Array(3).fill('正在处理'))
})

it('reads the one line a status keeps of a step', () => {
  expect(doingElsewhere(undefined, undefined)).toBe('正在回复')
  expect(doingElsewhere('web_fetch', 'https://hario.com/a')).toBe('正在查看网页')
  expect(doingElsewhere('write', '…\\me\\竞品.xlsx')).toBe('正在编写内容')
  expect(doingElsewhere('pwsh', 'curl https://x.cn -H "Authorization: Bearer abc"')).toBe('正在处理')
})

it('says the step still running when several began together', () => {
  const call = (name: string, state: string, input: object) => ({ type: 'tool-call', name, state, input })
  const blocks = [call('web_fetch', 'running', { url: 'https://a.cn' }), call('read', 'completed', { path: 'b.txt' })]
  expect(doingWords([{ role: 'assistant', blocks }] as never)).toBe('正在查看网页')
})

it('goes back to thinking once the step is behind it', () => {
  const step = { role: 'assistant', blocks: [{ type: 'tool-call', name: 'read', input: {} }] }
  const thought = { role: 'reasoning', blocks: [{ type: 'text', text: 'hm' }] }
  expect(doingWords([step, thought] as never)).toBe('正在思考')
  expect(doingWords([thought, step] as never)).toBe('正在查看资料')
})

it('says the service is busy while a refused request is asked again, until anything newer comes', () => {
  const read = { kind: 'tool-call', name: 'read', input: {}, state: 'completed' }
  const again = (retry: AgentSessionProviderRetry) => ({
    kind: 'status',
    tone: 'warning',
    ...agentSessionFailureWords(agentSessionFailureFact('providerRetrying', { retry }), { agentName: 'DSH', surface: 'row' })
  })
  // Through the chat's own reading of its record, as the page gets it.
  const said = (...bodies: object[]): string =>
    doingWords(
      projectStructuredAgentSessionMessages(
        bodies.map((body, at) => ({ itemId: `i${at}`, sequence: at + 1, revision: 1, observedAt: at + 1, body })) as never,
        [],
        []
      )
    )
  expect(said(read, again({ error: 'rate_limit', status: 429, attempt: 2 }))).toBe('模型服务繁忙，正在重试')
  expect(said(read, again({ error: 'SERVER', status: 503 }))).toBe('模型服务繁忙，正在重试')
  expect(said(read, again({ error: 'TRANSPORT' }))).toBe('连接不稳定，正在重试')
  expect(said(again({ error: 'rate_limit' }), read)).toBe('正在查看资料')
})
