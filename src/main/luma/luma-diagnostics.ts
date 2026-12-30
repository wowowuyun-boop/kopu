// The log a tester can hand over. Everything goes through `clean`, which only lets known words, counts and places in our
// own files through; free text (messages, names, paths, addresses) never gets in, so there is nothing to wash out later.
import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { release } from 'node:os'
import { join } from 'node:path'
import { isAgentSessionFailureKind } from '../../shared/agent-session/failures/agent-session-failure'
import type { AgentJournalRenderItem } from '../../shared/agent-session/journal/agent-session-journal-types'
import { sliceTailAtCodeUnitLimit } from '../../shared/text/surrogate-safe-text-slice'
import { redactString } from '../../shared/observability/redactor'
import {
  stripAnsiEscapeSequences,
  TERMINAL_CONTROL_CHARACTER_PATTERN
} from '../../shared/terminal/protocol/escape/ansi-escape-sequences'
import type { Bot } from '../../shared/bot-types'
import { LUMA_VERSION } from './luma-about'

/** One file; the one before it is kept too, so the log never takes more than twice this. */
export const MAX = 512 * 1024
const EVENTS = ['startup', 'turn', 'tool', 'approval', 'question', 'feature', 'download', 'sign-in', 'update-unavailable', 'error']
const WORDS = new Set([
  // Where it happened.
  'startup', 'runtime', 'window', 'page', 'chat', 'settings', 'links', 'timers', 'usage', 'me', 'assets', 'log',
  'start', 'before-link', 'after-link',
  // What kind of tool.
  'read', 'write', 'command', 'web', 'other',
  // How it went.
  'running', 'completed', 'interrupted', 'failed', 'expired', 'unverifiable', 'success', 'failure', 'cancellation', 'superseded',
  'pending', 'cancelled', 'resolved', 'allow_once', 'allow_always', 'reject_once', 'reject_always', 'unknown',
  // Who answers.
  'dsh', 'codex', 'antigravity', 'claude',
  'Error', 'TypeError', 'RangeError', 'SyntaxError', 'ReferenceError', 'AbortError', 'TimeoutError', 'LumaError',
  'ENOENT', 'EACCES', 'EPERM', 'EBUSY', 'EEXIST', 'EMFILE', 'ENOSPC', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT',
  'ENOTFOUND', 'EAI_AGAIN', 'EADDRINUSE', 'EPIPE', 'SQLITE_BUSY', 'SQLITE_CORRUPT', 'SQLITE_FULL',
  'LUMA_DIRECT_BLOCKED', 'crashed', 'oom', 'killed', 'launch-failed', 'integrity-failure', 'abnormal-exit', 'clean-exit'
])
const known = (word: unknown): string => (typeof word === 'string' && WORDS.has(word) ? word : 'unknown')
const count = (n: unknown): number | null =>
  typeof n === 'number' && Number.isFinite(n) && n >= 0 && n < 1e15 ? Math.round(n) : null
/** A model by the names their makers give them; one an owner named is only `other`. */
const modelName = (value: unknown): string =>
  !value || value === 'automatic' ? 'automatic'
  : typeof value === 'string' && /^(?:deepseek|gpt|gemini|claude|codex|o\d)(?:[-.][a-z0-9]{1,9}){0,6}$/i.test(value) ? value : 'other'

/** A file of the program itself, as built. Any other place in a stack is only counted by its line. */
const OWN_FILE = /[\\/]app[\\/]out[\\/]((?:main|renderer|preload|cli|shared)[\\/](?:(?:chunks|assets)[\\/])?[\w.-]{1,90}\.m?js)$/
const FRAME_FILE = /^(?:main|renderer|preload|cli|shared)\/(?:(?:chunks|assets)\/)?[\w.-]{1,90}\.m?js$/
type Frame = [string, number | null, number | null]

/** An error as it may be kept: what kind, its code, and the lines of our own files it went through. */
export function safeFault(error: unknown): { error: string; code: string; stack: Frame[] } {
  const { name, code, stack } = (error && typeof error === 'object' ? error : {}) as Record<string, unknown>
  return {
    error: known(name),
    code: known(code),
    stack: [...(typeof stack === 'string' ? stack.slice(0, 20_000) : '').matchAll(/^\s*at (?:.*\()?(.+?):(\d{1,8}):(\d{1,8})\)?\s*$/gm)]
      .slice(0, 12)
      .map((frame): Frame => [OWN_FILE.exec(frame[1]!)?.[1]?.replaceAll('\\', '/') ?? '', Number(frame[2]), Number(frame[3])])
  }
}

const SIGN_IN_DETAIL_MAX_CHARS = 240
const SIGN_IN_URL_WITH_PARAMS = /https?:\/\/[^\s"'<>]*[?#][^\s"'<>]*/gi
const SIGN_IN_SECRET =
  /(?<![A-Za-z0-9._-])(?:ya29\.[A-Za-z0-9._-]+|AIza[0-9A-Za-z_-]{20,}|sk-[A-Za-z0-9_-]{8,}|Bearer\s+\S+)(?![A-Za-z0-9._-])|(?<![A-Za-z0-9/_-])(?:1\/\/[A-Za-z0-9._-]{16,}|4\/[0-9A-Za-z_-]{15,})(?![A-Za-z0-9/_-])|(?<![\w-])["']?(?:auth(?:orization)?[-_]?code|oauth[-_]?code|access[-_]?token|refresh[-_]?token|id[-_]?token)["']?\s*[:=]\s*(?:"[^"\\\r\n]*"|'[^'\\\r\n]*'|[^\s"',}\])]+)/gi
const SIGN_IN_EMAIL =
  /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@(?!\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?(?![A-Za-z0-9.-]))[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}(?![A-Za-z0-9-]|\.[A-Za-z0-9])/g
const SIGN_IN_PATH = /(?:[A-Za-z]:\\[^\s"'<>]+|\/(?:Users|home|tmp|var|etc|mnt|opt)\/[^\s"'<>]+)/g
const SIGN_IN_REDACTED_TAG = /\[redacted(?::[^\]]+)?\]/g

/** Strips emails, codes, tokens, URL query params, and local paths from a sign-in failure line. */
export function cleanSignInDetail(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null
  }
  const plain = stripAnsiEscapeSequences(value).replace(TERMINAL_CONTROL_CHARACTER_PATTERN, '')
  const cleaned = redactString(
    plain
      .replace(SIGN_IN_URL_WITH_PARAMS, '[redacted]')
      .replace(SIGN_IN_SECRET, '[redacted]')
      .replace(SIGN_IN_EMAIL, '[redacted]')
      .replace(SIGN_IN_PATH, '[redacted]')
  )
    .replace(SIGN_IN_SECRET, '[redacted]')
    .replace(SIGN_IN_EMAIL, '[redacted]')
    .replace(SIGN_IN_REDACTED_TAG, '[redacted]')
    .replace(/\s+/g, ' ')
    .trim()
  if (!cleaned) {
    return null
  }
  // agy prints browser instructions before the actual OAuth failure.
  return cleaned.length > SIGN_IN_DETAIL_MAX_CHARS
    ? `…${sliceTailAtCodeUnitLimit(cleaned, SIGN_IN_DETAIL_MAX_CHARS - 1).trimStart()}`
    : cleaned
}

type Fields = Record<string, unknown>
/** What may be written, shown and handed over: read back from the file, a row goes through here again. */
export function clean(row: Fields): Fields | null {
  if (typeof row.event !== 'string' || !EVENTS.includes(row.event)) {
    return null
  }
  const result: Fields = { at: count(row.at), event: row.event }
  for (const key of ['step', 'state', 'provider', 'tool', 'answer', 'error', 'code']) {
    if (key in row) {
      result[key] = known(row[key])
    }
  }
  for (const key of ['ms', 'firstMs', 'tokens', 'contextTokens', 'choice', 'times', 'exitCode']) {
    if (key in row) {
      result[key] = count(row[key])
    }
  }
  if (row.event === 'sign-in' && 'detail' in row) {
    const detail = cleanSignInDetail(row.detail)
    if (detail) {
      result.detail = detail
    }
  }
  if ('model' in row) {
    result.model = modelName(row.model)
  }
  if ('reason' in row) {
    result.reason = isAgentSessionFailureKind(row.reason) ? row.reason : 'unknown'
  }
  if (row.event === 'startup') {
    result.version = LUMA_VERSION
    result.os = `${process.platform} ${release().replace(/[^\d.]/g, '')} ${process.arch}`
  }
  if (Array.isArray(row.stack)) {
    result.stack = row.stack.slice(0, 12).flatMap((frame: unknown) =>
      Array.isArray(frame)
        ? [[typeof frame[0] === 'string' && FRAME_FILE.test(frame[0]) ? frame[0] : '', count(frame[1]), count(frame[2])]]
        : []
    )
  }
  return result
}

export function paths(root: string): { dir: string; off: string; file: string; old: string } {
  const dir = join(root, 'diagnostics')
  return { dir, off: join(root, 'diagnostics.off'), file: join(dir, 'current.jsonl'), old: join(dir, 'previous.jsonl') }
}

export function logEvent(event: string, fields: Fields, root = process.env.LUMA_ROOT): void {
  if (!root) {
    return
  }
  try {
    const { dir, off, file, old } = paths(root)
    const row = existsSync(off) ? null : clean({ ...fields, event, at: Date.now() })
    if (!row) {
      return
    }
    mkdirSync(dir, { recursive: true })
    const line = `${JSON.stringify(row)}\n`
    if (existsSync(file) && statSync(file).size + Buffer.byteLength(line) > MAX) {
      renameSync(file, old)
    }
    appendFileSync(file, line)
  } catch {
    // A full disk must not stop a chat.
  }
}

let lastFault = { text: '', at: 0 }
/** The same thing going wrong over and over is one line a minute. */
export function logFault(step: string, error: unknown): void {
  const fault = safeFault(error)
  const text = JSON.stringify([step, fault])
  if (text !== lastFault.text || Date.now() - lastFault.at > 60_000) {
    lastFault = { text, at: Date.now() }
    logEvent('error', { step, ...fault })
  }
}

/** The program's own warnings that carry an error, kept as the kind of error alone. */
export function logFaults(): void {
  logEvent('startup', { ms: process.uptime() * 1000, step: 'runtime' })
  process.on('uncaughtExceptionMonitor', (error) => logFault('runtime', error))
  for (const method of ['warn', 'error'] as const) {
    const print = console[method].bind(console)
    console[method] = (...args: unknown[]) => {
      print(...args)
      const error = args.find((arg) => arg instanceof Error)
      if (error) {
        logFault('runtime', error)
      }
    }
  }
}

const toolKind = (name: string): string =>
  /write|edit|patch|delete|create/i.test(name) ? 'write'
  : /web|fetch|browser|search_query|navigate/i.test(name) ? 'web'
  : /read|list|find|glob|grep|search|view/i.test(name) ? 'read'
  : /shell|exec|command|pwsh|bash|terminal/i.test(name) ? 'command' : 'other'

/** One finished turn: how long, how many tokens, which kinds of tool, and what was asked of the owner. */
export function logTurn(items: readonly AgentJournalRenderItem[], bot: Pick<Bot, 'agent' | 'launch'> | null, outcome?: unknown): void {
  const at = items.findLastIndex(({ body }) => body.kind === 'turn')
  const turn = items[at]?.body
  if (turn?.kind !== 'turn') {
    return
  }
  const start = turn.requestedAt ?? turn.startedAt
  const own = items.filter((item) => start === undefined || item.observedAt >= start)
  const first = own.find(
    ({ body, agentId }) => !agentId && body.kind === 'message' && body.role === 'assistant' && body.blocks.some((block) => block.type === 'text' && block.text)
  )
  const used = turn.contextUsage?.used
  const failed = own.findLast(({ body }) => body.kind === 'status' && body.failure)?.body
  logEvent('turn', {
    provider: bot?.agent,
    model: used?.kind === 'report' ? used.model : bot?.launch?.model,
    state: turn.outcome ?? outcome ?? turn.state,
    ms: turn.durationMs ?? (start !== undefined ? (turn.completedAt ?? Date.now()) - start : null),
    firstMs: first && start !== undefined ? first.observedAt - start : null,
    ...(used?.kind === 'estimate'
      ? { tokens: used.usage.inputTokens + used.usage.outputTokens + used.usage.cacheReadInputTokens + used.usage.cacheCreationInputTokens }
      : {}),
    ...(used?.kind === 'report' ? { contextTokens: used.usedTokens } : {}),
    ...(failed?.kind === 'status' ? { reason: failed.failure?.kind } : {})
  })
  const tools = new Map<string, number>()
  for (const { body, observedAt } of own) {
    if (body.kind === 'tool-call') {
      const key = `${toolKind(body.name)} ${body.state}`
      tools.set(key, (tools.get(key) ?? 0) + 1)
    } else if (body.kind === 'approval' || body.kind === 'question') {
      const index = body.options.findIndex((option) => option.id === body.resolution.selectedOptionId)
      logEvent(body.kind, {
        state: body.resolution.state,
        ...(body.kind === 'approval' ? { answer: body.options[index]?.intent } : {}),
        choice: index < 0 ? null : index + 1,
        ms: body.resolution.resolvedAt === null ? null : body.resolution.resolvedAt - observedAt
      })
    }
  }
  tools.forEach((times, key) => {
    const [tool, state] = key.split(' ')
    logEvent('tool', { tool, state, times })
  })
}
