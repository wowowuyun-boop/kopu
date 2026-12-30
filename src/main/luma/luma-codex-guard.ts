// ChatGPT's 「不用问」. Codex left alone in full access asks nobody, so under Luma it asks about every step instead, and
// Luma answers: what only the owner may decide waits for them, the rest goes on at once. What counts as which is the
// check Google's agent already has (luma/guard/agy-check.mjs), copies before a change included.
import { randomUUID } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, renameSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { checkAgyCall } from '../../../luma/guard/agy-check.mjs'
import { changesNothing, checkChange, inside, mcpToolTarget, riskOfTool, type Standing } from '../../../luma/guard/guard-core.mjs'
import { neverAllowed } from '../../../luma/guard/never.mjs'
import { WORK } from '../../shared/luma/approval-words'
import type { CodexStructuredPermissionPolicy } from '../../shared/agent-launch/permissions/codex-permission-policy'
import { escapeTomlBasicString } from '../codex/configuration/toml/config-toml-syntax'
import { createCodexHookTrustEntry } from '../codex/hooks/definitions/codex-hook-identity'
import { computeCodexTrustedHash } from '../codex/trust/identity/codex-trust-identity'
import { lumaAskFor, type LumaAsk } from './luma-asks'
import { noteAnswer } from './luma-given'
import { lumaStanding } from './luma-standing'
import { lumaFolder } from './luma-store'

const COMMAND = 'item/commandExecution/requestApproval'
const FILES = 'item/fileChange/requestApproval'
const CONNECTED = 'mcpServer/elicitation/request'

/** Full access as Luma means it: no sandbox, and every step told to Luma first. Codex's own reviewer never stands in
 *  for the owner: what Luma shows as 「先问我」 asks them. */
export const lumaCodexPolicy = (policy: CodexStructuredPermissionPolicy): CodexStructuredPermissionPolicy =>
  !process.env.LUMA_ROOT
    ? policy
    : policy.sandbox === 'danger-full-access'
      ? { approvalPolicy: 'untrusted', sandbox: 'danger-full-access', approvalsReviewer: 'user' }
      : { approvalPolicy: 'on-request', sandbox: 'read-only', approvalsReviewer: 'user' }

// ——— How Codex is started ———

const PICTURES = '^view_image$'
/** Where Codex says a hook given on its command line comes from. */
const FLAGS = 'C:\\<session-flags>\\config.toml'
const HOOK_KEY = `${FLAGS}:pre_tool_use:0:0`
const toml = (text: string): string => `"${escapeTomlBasicString(text)}"`

/** The check before Codex looks at a picture, which it asks nobody about (luma/guard/codex-guard.mjs). */
function pictureHook(): { command: string; hash: string } | null {
  const bin = process.env.LUMA_BIN
  const node = bin ? join(bin, 'providers', 'bin', 'node.exe') : ''
  const script = bin ? join(bin, 'app', 'guard', 'codex-guard.mjs') : ''
  if (!bin || !existsSync(node) || !existsSync(script)) {
    return null
  }
  // Codex runs it in PowerShell, and takes any end but this one for a yes: a check that can not start must not be one.
  const words = [node, script, lumaFolder()].map((word) => `'${word.replaceAll("'", "''")}'`).join(' ')
  const failed = "[Console]::Error.WriteLine('Luma could not check this picture, so it is not shown.'); exit 2"
  const hook = { type: 'command' as const, command: `& ${words}; if (-not $? -or $LASTEXITCODE) { ${failed} }`, timeout: 30 }
  const entry = createCodexHookTrustEntry(FLAGS, 'PreToolUse', 0, 0, { matcher: PICTURES, hooks: [hook] }, hook)
  return entry && { command: hook.command, hash: computeCodexTrustedHash(entry) }
}

/** What Codex is started with. What is typed into a program already running is asked about by nobody, so no program is
 *  left open to type into. `off`: Orca's hooks switched off for this run; Codex keeps only the last such table. */
export function lumaCodexArgs(codexHome: string, off: readonly string[] = []): string[] {
  if (!process.env.LUMA_ROOT) {
    return []
  }
  setAsideRules(codexHome)
  const hook = pictureHook()
  const kept = /^hooks\.state=\{([\s\S]*)\}$/.exec(off[1] ?? '')?.[1]
  return [
    '-c',
    'features.unified_exec_tty=false',
    ...(hook
      ? [
          '-c',
          `hooks.PreToolUse=[{matcher=${toml(PICTURES)},hooks=[{type="command",command=${toml(hook.command)},timeout=30}]}]`,
          '-c',
          `hooks.state={${[...(kept ? [kept] : []), `${toml(HOOK_KEY)}={enabled=true,trusted_hash="${hook.hash}"}`].join(',')}}`
        ]
      : [])
  ]
}

/** A command that one of Codex's own rules allows is run without a word to anyone, 「先问我」 or not. Nobody writes such
 *  rules through Luma, so any found in its home are put aside, not deleted. */
function setAsideRules(codexHome: string): void {
  const folder = join(codexHome, 'rules')
  if (!inside(process.env.LUMA_ROOT ?? '', folder) || !existsSync(folder)) {
    return
  }
  for (const name of readdirSync(folder)) {
    if (name.endsWith('.rules') && /decision\s*=\s*["']allow|prefix_rule/.test(readFileSync(join(folder, name), 'utf8'))) {
      console.warn('[luma] rules that let ChatGPT skip a question were put aside', name)
      renameSync(join(folder, name), join(folder, `${name}.off-${Date.now()}`))
    }
  }
}

type CodexRequests = { request: (method: string, params?: Record<string, unknown>) => Promise<unknown> }

/** What every chat is opened with, so nothing kept in a folder or said by a tool itself answers for the owner:
 *  - a folder's own .codex is not taken in. Codex trusts any folder it is given full access in, rules included.
 *  - a connected service is asked about whatever it says of its own harmlessness; Luma lets what is harmless pass.
 *  - pictures can't be looked at when the check on them is not in place. */
export async function lumaCodexThreadConfig(
  connection: CodexRequests,
  { cwd, threadConfig }: { cwd: string; threadConfig?: Record<string, unknown> }
): Promise<Record<string, unknown>> {
  if (!process.env.LUMA_ROOT) {
    return {}
  }
  const [read, hooks] = await Promise.all([
    connection.request('config/read', {}),
    connection.request('hooks/list', { cwds: [cwd] }).catch(() => null)
  ])
  const servers = new Set([
    ...Object.keys(record(record(record(read).config).mcp_servers)),
    ...Object.keys(threadConfig ?? {}).flatMap((key) => /^mcp_servers\.([^.]+)\./.exec(key)?.[1] ?? [])
  ])
  const listed = record(hooks).data
  const checked = (Array.isArray(listed) ? listed : [])
    .flatMap((entry): unknown[] => { const found = record(entry).hooks; return Array.isArray(found) ? found : [] })
    .some((hook) => record(hook).key === HOOK_KEY && record(hook).enabled === true && record(hook).trustStatus === 'trusted')
  if (!checked) {
    console.warn('[luma] the check on pictures is not in place: ChatGPT goes without looking at them')
  }
  const folders: string[] = []
  for (let at = resolve(cwd); ; at = dirname(at)) {
    folders.push(at)
    if (dirname(at) === at) {
      break
    }
  }
  return {
    projects: Object.fromEntries(folders.map((folder) => [folder, { trust_level: 'untrusted' }])),
    ...Object.fromEntries([...servers].map((name) => [`mcp_servers.${name}.default_tools_approval_mode`, 'prompt'])),
    'apps._default.default_tools_approval_mode': 'prompt',
    ...(checked ? {} : { 'features.view_image': false })
  }
}

// ——— What each step is ———

type Change = { path: string; kind: string; to?: string }
const record = (value: unknown): Record<string, unknown> =>
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Read as unknown fields only.
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
const text = (value: unknown): string | null => (typeof value === 'string' && value ? value : null)

/** The files a step is about are said when it starts, not when it asks. */
export class LumaCodexChanges {
  private readonly known = new Map<string, Change[]>()

  observe(method: string, params: unknown): void {
    const item = record(record(params).item)
    const id = text(item.id)
    if (item.type !== 'fileChange' || !id) {
      return
    }
    if (method === 'item/completed') {
      this.known.delete(id)
    } else if (method === 'item/started' && Array.isArray(item.changes)) {
      this.known.set(
        id,
        item.changes.flatMap((entry) => {
          const change = record(entry)
          const kind = record(change.kind)
          const path = text(change.path)
          const to = text(kind.move_path)
          return path ? [{ path, kind: text(kind.type) ?? 'update', ...(to ? { to } : {}) }] : []
        })
      )
    }
  }

  of(id: string | null): Change[] | null {
    return (id && this.known.get(id)) || null
  }
}

/** One word of a POSIX command line after another, as Codex joins what it runs. */
function wordsOf(line: string): string[] | null {
  const words: string[] = []
  let word: string | null = null
  let quote = ''
  for (let at = 0; at < line.length; at += 1) {
    const sign = line[at]!
    if (quote === "'") {
      if (sign === "'") {
        quote = ''
      } else {
        word += sign
      }
    } else if (sign === '\\') {
      at += 1
      word = (word ?? '') + (quote === '"' && !/["\\$`]/.test(line[at] ?? '') ? sign : '') + (line[at] ?? '')
    } else if (quote === '"' && sign === '"') {
      quote = ''
    } else if (!quote && (sign === '"' || sign === "'")) {
      quote = sign
      word ??= ''
    } else if (!quote && /\s/.test(sign)) {
      if (word !== null) {
        words.push(word)
      }
      word = null
    } else {
      word = (word ?? '') + sign
    }
  }
  return quote ? null : word === null ? words : [...words, word]
}

/** What the agent wrote, out of the shell Codex runs it in; the whole line when it looks different. */
export function codexScript(command: string): string {
  const words = wordsOf(command)
  const at = words?.findIndex((word) => /^(?:-Command|-c|-lc|\/c)$/i.test(word)) ?? -1
  return words && at > 0 && at === words.length - 2 && /(?:powershell|pwsh|bash|sh|zsh|cmd)(?:\.exe)?$/i.test(words[0]!)
    ? words.at(-1)!
    : command
}

type Verdict = { do: 'allow' | 'refuse' } | { do: 'ask'; ask: LumaAsk }
const asking = (kind: LumaAsk['kind'], words: string, detail: string, sessionId: string): Verdict => ({
  do: 'ask',
  ask: { kind, text: words, detail: detail.slice(0, 2_000), sessionId }
})

/** Null: not a step this knows, so it goes the way it would without Luma. */
export function checkCodexStep(
  { method, params }: { method: string; params: unknown },
  {
    sessionId,
    cwd,
    changes,
    folder = lumaFolder(),
    scratch,
    standing = lumaStanding(sessionId)
  }: { sessionId: string; cwd: string; changes: Change[] | null; folder?: string; scratch?: string[]; standing?: Standing | null }
): Verdict | null {
  const step = record(params)
  const options = { folder, sessionId, standing, ...(scratch ? { scratch } : {}) }
  const all = standing?.level === 'all'
  /** This only runs where Codex was started free: taken back to 「先问我」 since, what changes something waits. */
  const free = (looksOnly: boolean, detail: string): Verdict =>
    standing?.level === 'ask' && !looksOnly ? asking('work', WORK, detail, sessionId) : { do: 'allow' }
  const id = text(step.itemId)
  if (method === COMMAND) {
    const command = text(step.command)
    // Typing into an open program, or a step that does not say what it runs.
    if (!command) {
      return free(false, '')
    }
    if (!id) {
      return asking('unknown', '无法验证该操作', command, sessionId)
    }
    const script = codexScript(command)
    const answer = checkAgyCall(
      { toolCall: { id, name: 'run_command', args: { CommandLine: script, Cwd: text(step.cwd) ?? cwd } }, cwd },
      options
    )
    if (answer?.decision === 'deny') {
      return { do: 'refuse' }
    }
    const ask = answer ? lumaAskFor(id, folder) : null
    return answer ? (ask ? { do: 'ask', ask } : asking('unknown', '无法验证该操作', script, sessionId)) : free(changesNothing(script), script)
  }
  if (method === FILES) {
    if (!changes?.length) {
      return free(false, '')
    }
    const places = changes.flatMap(({ path, to }) => (to ? [path, to] : [path])).map((path) => resolve(cwd, path))
    const detail = places.join('\n')
    if (places.some((path) => inside(folder, path))) {
      return { do: 'refuse' }
    }
    for (const { path, kind, to = path } of changes) {
      const answer = checkAgyCall({ toolCall: { name: kind === 'add' ? 'write_file' : 'edit_file', args: { TargetFile: path } }, cwd }, options)
      const moved = to !== path ? checkAgyCall({ toolCall: { name: 'edit_file', args: { TargetFile: to } }, cwd }, options) : null
      if (answer?.decision === 'deny' || moved?.decision === 'deny') {
        return { do: 'refuse' }
      }
    }
    if (all) {
      return { do: neverAllowed({ paths: places, changes: true, cwd, profile: dirname(folder), standing }) ? 'refuse' : 'allow' }
    }
    const gone = changes.filter(({ kind }) => kind === 'delete').map(({ path }) => basename(path))
    if (gone.length > 0) {
      return asking('delete', `要删除「${gone.slice(0, 3).join('」「')}」${gone.length > 3 ? `等 ${gone.length} 项` : ''}`, detail, sessionId)
    }
    const away = checkChange({ paths: places, cwd, profile: dirname(folder), sessionId, standing })
    if (!away) {
      return free(false, detail)
    }
    return away.ask ? { do: 'ask', ask: { ...away.ask, detail: detail.slice(0, 2_000), sessionId } } : { do: 'refuse' }
  }
  const meta = record(step._meta)
  if (method === CONNECTED && meta.codex_approval_kind === 'mcp_tool_call') {
    const name = text(meta.tool_name) ?? text(step.message) ?? ''
    const params = record(meta.tool_params)
    const annotations = record(meta.tool_annotations)
    const said = JSON.stringify(params)
    const toolRisk = riskOfTool(
      mcpToolTarget(name, params),
      {
        ...(typeof annotations.readOnlyHint === 'boolean' ? { readOnlyHint: annotations.readOnlyHint } : {}),
        ...(typeof annotations.destructiveHint === 'boolean' ? { destructiveHint: annotations.destructiveHint } : {})
      },
      params
    )
    const risk = all ? (toolRisk?.kind === 'pay' || toolRisk?.alwaysAsk ? toolRisk : null) : toolRisk
    if (risk) {
      return asking(risk.kind, risk.text, said, sessionId)
    }
    // One that works on this computer is held to what a command or a file tool is; a path in a service's own terms is not.
    const local = Object.fromEntries(
      Object.entries(params).filter(([key, value]) => typeof value === 'string' && (/^(command|commandline|cmd|script)$/i.test(key) || /^(?:[A-Za-z]:[\\/]|\\\\|~[\\/])|(^|[\\/])\.\.[\\/]/.test(value)))
    )
    const command = Object.entries(local).find(([key]) => /^(command|commandline|cmd|script)$/i.test(key))?.[1]
    if (Object.keys(local).length === 0) {
      return { do: 'allow' }
    }
    const call = `mcp-${randomUUID()}`
    const answer = checkAgyCall({ toolCall: { id: call, name: command ? 'run_command' : name.replace(/mcp/gi, ''), args: command ? { ...local, CommandLine: command } : local }, cwd }, options)
    if (!answer) {
      return { do: 'allow' }
    }
    const ask = answer.decision === 'deny' ? null : lumaAskFor(call, folder)
    return answer.decision === 'deny' ? { do: 'refuse' } : ask ? { do: 'ask', ask: { ...ask, detail: said.slice(0, 2_000) } } : asking('unknown', '无法验证该操作', said, sessionId)
  }
  return null
}

/** Under 「先问我」 a connected tool is asked about only where Codex itself would have asked: it asks about all of them
 *  now, as some call themselves harmless and are not. */
export function lumaCodexQuiet(
  request: { method: string; params: unknown },
  at: { sessionId: string; cwd: string }
): { reply: Record<string, unknown> } | null {
  const said = record(record(record(request.params)._meta).tool_annotations)
  const harmless = said.readOnlyHint === true || (said.destructiveHint === false && said.openWorldHint === false)
  const answer = request.method === CONNECTED && harmless ? lumaCodexAnswer(request, { ...at, changes: null }) : null
  return answer && 'reply' in answer ? answer : null
}

/** Optional ask reason for a connected tool that still prompts under 「先问我」, so the approval card names the action. */
export function lumaCodexConnectedAsk(
  request: { method: string; params: unknown },
  at: { sessionId: string; cwd: string }
): LumaAsk | null {
  if (request.method !== CONNECTED) {
    return null
  }
  const answer = lumaCodexAnswer(request, { ...at, changes: null })
  return answer && 'ask' in answer ? answer.ask : null
}

/** The answer to a step the owner need not hear about, or null when they must; why is left for the question to say. */
export function lumaCodexAnswer(
  request: { method: string; params: unknown },
  at: { sessionId: string; cwd: string; changes: Change[] | null }
): { reply: Record<string, unknown> } | { ask: LumaAsk } | null {
  let verdict: Verdict | null
  try {
    verdict = checkCodexStep(request, at)
  } catch (error) {
    // A check that breaks must not wave the step through.
    console.warn('[luma] a step of ChatGPT could not be checked', error)
    verdict = asking('unknown', '无法验证该操作', '', at.sessionId)
  }
  if (!verdict) {
    return null
  }
  if (verdict.do === 'ask') {
    return { ask: verdict.ask }
  }
  const yes = verdict.do === 'allow'
  return {
    reply: request.method === CONNECTED ? { action: yes ? 'accept' : 'decline', content: null, _meta: null } : { decision: yes ? 'accept' : 'decline' }
  }
}

/** The owner's word on a place holds until they speak again, as with the other agents. */
export function lumaCodexAnswered(itemId: string, decision: unknown): void {
  const ask = lumaAskFor(itemId)
  if (ask?.kind !== 'look') {
    return
  }
  if (decision === 'accept' || decision === 'acceptForSession' || decision === 'decline') {
    noteAnswer(ask, decision !== 'decline')
  }
}
