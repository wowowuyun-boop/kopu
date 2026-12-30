// The log may leave this computer by the owner's own hand, so what gets into it is tried with everything it must not hold.
import { appendFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir, userInfo } from 'node:os'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AgentJournalRenderItem } from '../../shared/agent-session/journal/agent-session-journal-types'
import { logEvent, logFault, logTurn, MAX, paths, safeFault } from './luma-diagnostics'
import { diagnostics } from './luma-export'

let root = ''
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'luma-log-'))
  process.env.LUMA_ROOT = root
})
afterEach(() => {
  delete process.env.LUMA_ROOT
  rmSync(root, { recursive: true, force: true })
})
const written = (): string => {
  const { file, old } = paths(root)
  return [old, file].map((path) => (existsSync(path) ? readFileSync(path, 'utf8') : '')).join('')
}
const rows = (): Record<string, unknown>[] => written().split('\n').filter(Boolean).map((line) => JSON.parse(line))

const KEY = ['sk', '0f9e8d7c6b5a49382716'].join('-')
const PRIVATE = [
  KEY,
  'zhang.san@example.com',
  'C:\\Users\\zhangsan\\Desktop\\季度预算.xlsx',
  'C:/Users/zhangsan/AppData/Local/secret.txt',
  '/home/zhangsan/plan.md',
  'https://example.com/a?token=abcdef',
  '预算大概三十万，别告诉别人',
  '小蓝',
  'zhangsan',
  'Bearer eyJhbGciOiJIUzI1NiJ9.e30.abc',
  '13800138000'
]
const clean = (text: string): void => {
  for (const secret of [...PRIVATE, userInfo().username, homedir(), root]) {
    expect(text).not.toContain(secret)
    expect(text).not.toContain(JSON.stringify(secret).slice(1, -1))
  }
  // Nothing but plain letters, digits and marks: any Chinese word or address would show.
  expect(text).toMatch(/^[\w\s{}[\]":,./-]*$/)
  expect(text).not.toMatch(/@|https?:|\\|sk-/)
}

describe('what an error leaves in the log', () => {
  it('is its kind, its code and places in our own files, whatever it said', () => {
    for (const secret of PRIVATE) {
      const error = Object.assign(new TypeError(`读不了 ${secret}\n    at ${secret}:1:2`), { code: secret, path: secret })
      error.stack = [
        `TypeError: ${error.message}`,
        `    at ${secret} (C:\\Users\\zhangsan\\Programs\\Lumako\\engine\\app\\out\\main\\chunks\\packed-backend-A1b2.js:12:345)`,
        `    at open (C:\\Users\\zhangsan\\work\\${secret}:7:8)`,
        `    at file:///C:/Users/zhangsan/engine/app/out/renderer/assets/index-9z.js:3:4`
      ].join('\n')
      logFault('runtime', error)
      logEvent(secret, {})
      logEvent('error', { step: secret, code: secret, error: secret, model: secret, reason: secret, tool: secret, state: secret, answer: secret, provider: secret, [secret]: secret, message: secret, ms: secret, stack: [[secret, 1, 2], secret, [`main/${secret}`, secret, 1]] })
      logEvent('feature', { step: 'chat', times: 1, name: secret })
    }
    const text = written()
    clean(text)
    expect(text).toContain('"error":"TypeError","code":"unknown"')
    expect(text).toContain('["main/chunks/packed-backend-A1b2.js",12,345]')
    expect(text).toContain('["renderer/assets/index-9z.js",3,4]')
  })

  it('keeps codes that help, and takes anything thrown', () => {
    expect(safeFault(Object.assign(new Error('x'), { code: 'ECONNREFUSED' }))).toMatchObject({ error: 'Error', code: 'ECONNREFUSED' })
    for (const odd of [null, undefined, KEY, 7, { name: KEY, stack: 9 }]) {
      expect(safeFault(odd)).toEqual({ error: 'unknown', code: 'unknown', stack: [] })
    }
  })

  it('is one line however often the same thing goes wrong', () => {
    const error = new Error('x')
    logFault('runtime', error)
    logFault('runtime', error)
    expect(rows()).toHaveLength(1)
  })
})

describe('what a turn leaves in the log', () => {
  const item = (body: object, observedAt: number): AgentJournalRenderItem => ({ itemId: String(observedAt), revision: 1, sequence: observedAt, observedAt, body }) as unknown as AgentJournalRenderItem
  const text = (value: string): object[] => [{ type: 'text', text: value }]

  it('is times, counts and kinds, never a word of it', () => {
    logTurn(
      [
        item({ kind: 'message', role: 'assistant', blocks: text('上一轮的话') }, 500),
        item({ kind: 'message', role: 'user', blocks: text(PRIVATE[6]!) }, 1_000),
        item({ kind: 'tool-call', name: 'read_file', state: 'completed', input: PRIVATE[2] }, 1_400),
        item({ kind: 'tool-call', name: 'pwsh', state: 'failed', input: KEY }, 1_500),
        item({ kind: 'tool-call', name: 'pwsh', state: 'failed', input: KEY }, 1_550),
        item({ kind: 'approval', title: PRIVATE[2], detail: KEY, options: [{ id: 'a', label: '小蓝', intent: 'allow_once' }, { id: 'b', label: '不', intent: 'reject_once' }], resolution: { state: 'resolved', selectedOptionId: 'b', resolvedAt: 4_000 } }, 1_600),
        item({ kind: 'message', role: 'assistant', blocks: text(PRIVATE[6]!) }, 1_800),
        item({ kind: 'status', text: KEY, failure: { kind: 'usageLimitReached', detail: { text: KEY } } }, 1_900),
        item({ kind: 'turn', turnId: 't', state: 'completed', outcome: 'success', requestedAt: 1_000, completedAt: 5_000, contextUsage: { used: { kind: 'estimate', usage: { inputTokens: 10, outputTokens: 5, cacheReadInputTokens: 1, cacheCreationInputTokens: 0 } } } }, 1_010)
      ],
      { agent: 'dsh', launch: { model: 'deepseek-v4-flash' } }
    )
    clean(written())
    expect(rows().map(({ at: _at, ...row }) => row)).toEqual([
      { event: 'turn', provider: 'dsh', model: 'deepseek-v4-flash', state: 'success', ms: 4_000, firstMs: 800, tokens: 16, reason: 'usageLimitReached' },
      { event: 'approval', state: 'resolved', answer: 'reject_once', choice: 2, ms: 2_400 },
      { event: 'tool', tool: 'read', state: 'completed', times: 1 },
      { event: 'tool', tool: 'command', state: 'failed', times: 2 }
    ])
  })

  it('names no model but by its maker’s name', () => {
    logTurn([item({ kind: 'turn', turnId: 't', state: 'completed' }, 1)], { agent: 'dsh', launch: { model: '小蓝专用' } })
    logTurn([item({ kind: 'turn', turnId: 't', state: 'completed' }, 1)], null)
    expect(rows().map((row) => row.model)).toEqual(['other', 'automatic'])
    // Read back, a row is what it was.
    expect(diagnostics(root, 'view').text.split('\n').map((line) => JSON.parse(line))).toEqual(rows())
    logTurn([], null)
    expect(rows()).toHaveLength(2)
  })
})

describe('the owner’s hand on the log', () => {
  it('never grows past two files, and drops the oldest', () => {
    const { dir, file, old } = paths(root)
    logEvent('feature', { step: 'chat' })
    for (let round = 0; round < 3; round++) {
      appendFileSync(file, `${'x'.repeat(MAX - statSync(file).size)}\n`)
      logEvent('feature', { step: 'chat' })
    }
    expect(readdirSync(dir).toSorted()).toEqual(['current.jsonl', 'previous.jsonl'])
    expect(statSync(file).size + statSync(old).size).toBeLessThan(2 * MAX + 200)
  })

  it('is turned off, on and emptied', () => {
    logEvent('feature', { step: 'chat' })
    expect(diagnostics(root, 'off')).toMatchObject({ enabled: false, totals: { chat: 1 } })
    logEvent('feature', { step: 'chat' })
    expect(diagnostics(root, 'view').totals).toEqual({ chat: 1 })
    expect(diagnostics(root, 'on').enabled).toBe(true)
    expect(diagnostics(root, 'clear')).toMatchObject({ text: '', totals: {} })
    expect(written()).toBe('')
  })

  it('is saved only as it was shown, washed once more, with the owner’s own words beside it', () => {
    logEvent('feature', { step: 'settings' })
    // Something else wrote in the file.
    appendFileSync(paths(root).file, `${JSON.stringify({ event: 'turn', at: 1, state: PRIVATE[6], [KEY]: KEY })}\n${KEY}\n{"event":"tu`)
    const shown = diagnostics(root, 'view')
    clean(shown.text)
    expect(diagnostics(root, 'export', '', 'older').folder).toBeNull()
    expect(existsSync(join(root, 'exports'))).toBe(false)
    const { folder } = diagnostics(root, 'export', '点了发送就卡住', shown.revision)
    const [name] = readdirSync(folder!)
    const zip = unzipSync(readFileSync(join(folder!, name!)))
    expect(Object.keys(zip).toSorted()).toEqual(['diagnostics.jsonl', 'note.txt'])
    expect(strFromU8(zip['diagnostics.jsonl']!)).toBe(shown.text)
    expect(strFromU8(zip['note.txt']!)).toBe('点了发送就卡住')
  })

  it('retains the OAuth error after a long prompt without exposing the pasted code', () => {
    logEvent('sign-in', {
      provider: 'antigravity',
      state: 'failed',
      detail: 'Browser instructions. '.repeat(15) + '4/0SecretAuthCode1234567890 token exchange failed: invalid_grant'
    })
    const shown = diagnostics(root, 'view')
    expect(shown.text).toContain('invalid_grant')
    expect(shown.text).not.toContain('SecretAuthCode')
  })

  it('keeps sanitized sign-in failure reasons in view and export while stripping emails, codes, tokens, and URL params', () => {
    logEvent('sign-in', {
      provider: 'antigravity',
      step: 'after-link',
      state: 'failed',
      exitCode: 1,
      detail:
        'Open https://accounts.google.com/o/oauth2/auth?code=4/0SecretAuthCode1234567890&state=abc for zhang.san@example.com with ya29.secretAccessToken and 1//0gSecretRefreshToken12345678 in C:\\Users\\zhangsan\\secret.txt: Account ineligible: not allowed'
    })
    const shown = diagnostics(root, 'view')
    expect(shown.text).toContain('"event":"sign-in"')
    expect(shown.text).toContain('"provider":"antigravity"')
    expect(shown.text).toContain('"exitCode":1')
    expect(shown.text).toContain('Account ineligible: not allowed')
    for (const secret of [
      'zhang.san@example.com',
      '4/0SecretAuthCode1234567890',
      'ya29.secretAccessToken',
      '1//0gSecretRefreshToken12345678',
      'state=abc',
      'C:\\Users\\zhangsan\\secret.txt'
    ]) {
      expect(shown.text).not.toContain(secret)
    }
    const { folder } = diagnostics(root, 'export', 'login failed', shown.revision)
    const [name] = readdirSync(folder!)
    const zip = unzipSync(readFileSync(join(folder!, name!)))
    expect(strFromU8(zip['diagnostics.jsonl']!)).toBe(shown.text)
  })

  it('says nothing and breaks nothing where it can not be written', () => {
    writeFileSync(join(root, 'diagnostics'), '')
    expect(() => logEvent('feature', { step: 'chat' })).not.toThrow()
  })
})
