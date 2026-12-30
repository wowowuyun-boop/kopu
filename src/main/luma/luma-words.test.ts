import { expect, it } from 'vitest'
import type { LumaJob } from '../../shared/luma/luma-contract'
import { doingText } from './luma-job-view'
import { lumaTakesTrouble, watchDispatch } from './luma-job-watch'
import { toolsText } from './luma-rules'
import { PROXY_DOWN_TEXT, withProxyCause } from './luma-proxy-state'
import { describe as statusOf } from './luma-status'

it('says the proxy is off for network errors only, and only while it is', () => {
  expect(withProxyCause('DeepSeek Messages transport failed', true)).toContain(PROXY_DOWN_TEXT)
  expect(withProxyCause('error sending request for url (https://a.com)', true)).toContain(PROXY_DOWN_TEXT)
  expect(withProxyCause('the user rejected tool "pwsh"', true)).toBe('the user rejected tool "pwsh"')
  expect(withProxyCause('DeepSeek Messages transport failed', false)).toBe('DeepSeek Messages transport failed')
})

it('names what is being done in at most 15 characters, never a command', () => {
  expect(doingText('整理收据', 'pwsh', null)).toBe('正在整理收据')
  expect(doingText('整理收据', 'read', null)).toBe('整理收据：正在阅读资料')
  expect(doingText('整理收据', 'read', '核对第三张收据')).toBe('核对第三张收据')
  expect(doingText('整理收据', undefined, 'running npm test')).toBe('正在整理收据')
  expect(doingText('把去年全部收据按月份整理成总表', 'read', null).length).toBeLessThanOrEqual(15)
})

it('keeps a job’s trouble on its card, except news a Bot waiting for the result needs', () => {
  watchDispatch('direct', { jobId: 'J1', sessionId: 's', back: false })
  watchDispatch('back', { jobId: 'J2', sessionId: 's', back: true })
  expect(lumaTakesTrouble('direct', { approval: {} })).toBe(true)
  expect(lumaTakesTrouble('back', { stopReason: 'needs-input' })).toBe(true)
  expect(lumaTakesTrouble('direct', { stopReason: 'errored' })).toBe(true)
  expect(lumaTakesTrouble('back', { stopReason: 'errored' })).toBe(false)
  expect(lumaTakesTrouble('someone-else', { stopReason: 'errored' })).toBe(false)
})

const job = (state: LumaJob['state'], title: string, changedAt: number, extra: Partial<LumaJob> = {}): LumaJob => ({
  id: title, person: 'owner', sessionId: 's', botId: null, title, doing: `正在${title}`, state, requirements: [], reason: null,
  resetsAt: null, question: null, summary: null, files: [], brief: null, startedAt: 0, changedAt, canAdd: true, canStop: true, canRetry: false, ...extra
})
const quiet = { question: null, asking: false, working: false, stopping: false, tool: undefined, trouble: null, offline: false }

it('puts a chat’s background in one sentence, what needs the owner first', () => {
  const say = (jobs: LumaJob[], own = {}) => statusOf('s', jobs, { ...quiet, ...own }, 1_000)
  expect(say([]).state).toBe('idle')
  expect(say([job('working', '整理收据', 1)]).text).toBe('正在整理收据')
  expect(say([job('working', 'A', 1), job('working', 'B', 1)]).text).toBe('正在处理 2 项任务：A、B')
  expect(say([job('working', 'A', 1), job('needs-you', 'B', 1)]).state).toBe('needs-you')
  expect(say([job('working', 'A', 1)], { offline: true }).text).toBe(PROXY_DOWN_TEXT)
  expect(say([], { offline: true }).state).toBe('offline')
  expect(say([job('failed', 'A', 5), job('done', 'B', 9)]).state).toBe('idle')
  expect(say([job('failed', 'A', 9, { reason: '额度用完了，21:40 恢复', resetsAt: 99 })])).toMatchObject({ state: 'limited', resetsAt: 99 })
})

it('tells a Bot where npm is, or that there is none', () => {
  expect(toolsText(['C:\\Program Files'], () => true)).toContain("& 'C:\\Program Files\\nodejs\\npm.cmd' install")
  expect(toolsText(['C:\\Program Files'], () => false)).toContain('没有装 npm')
})
