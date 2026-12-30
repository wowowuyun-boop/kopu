// Why Luma's guard stopped a tool call for the owner: the agent's protocol carries only the call's id,
// so the guard leaves the reason in a file named after it.
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { agyOwn } from '../../../luma/guard/agy-check.mjs'
import { checkChange, isMcpToolCall, mcpToolTarget, riskOfCommand, riskOfTool, touchesOwnData, type Standing } from '../../../luma/guard/guard-core.mjs'
import { neverAllowed } from '../../../luma/guard/never.mjs'
import { WORK } from '../../shared/luma/approval-words'
import { lumaFolder } from './luma-store'

export type LumaAsk = { /** `own`: one of Luma's own commands, which nobody is asked about. `work`: ordinary work, asked once a turn. */
  kind: 'delete' | 'publish' | 'pay' | 'unknown' | 'system' | 'own' | 'look' | 'work'; text: string; detail: string; workspace?: string; place?: string; /** A yes covers changing what lies there. */ change?: true; alwaysAsk?: true; sessionId?: string | null }

const DAY_MS = 24 * 60 * 60_000

const askPath = (callId: string, folder = lumaFolder()): string =>
  join(folder, 'asks', `${callId.replace(/[^\w.-]/g, '_')}.json`)

export function lumaAskFor(callId: string | undefined, folder?: string): LumaAsk | null {
  if (!process.env.LUMA_ROOT || !callId) {
    return null
  }
  try {
    const path = askPath(callId, folder)
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Written only by Luma's own guard.
    return JSON.parse(readFileSync(path, 'utf8')) as LumaAsk
  } catch {
    return null
  }
}

/** For a check made here, beside those the guards leave themselves. */
export function noteLumaAsk(callId: string, ask: LumaAsk): void {
  const path = askPath(callId)
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, JSON.stringify({ at: Date.now(), ...ask }))
}

const CHANGES = /write|edit|replace|create|patch|delete|remove|move|rename/i

/** The same check on the command an Antigravity question names, for when its hook did not run or left
 *  another id: an unchecked command must never be answered by Orca itself. */
const unwrapMcpArgs = (input: object): unknown => {
  const rec = input as Record<string, unknown>
  if (rec.Arguments && typeof rec.Arguments === 'object') return rec.Arguments
  if (rec.arguments && typeof rec.arguments === 'object') return rec.arguments
  return input
}

export function lumaAskOfCommand(
  call: { toolCallId: string; rawInput?: unknown },
  cwd: string,
  folder?: string,
  sessionId?: string,
  standing: Standing | null = null
): LumaAsk | null {
  if (!process.env.LUMA_ROOT || typeof call.rawInput !== 'object' || call.rawInput === null) {
    return null
  }
  const input = call.rawInput
  const script = ['CommandLine', 'command', 'Command', 'Input', 'input']
    .map((key): unknown => Reflect.get(input, key))
    .find((value) => typeof value === 'string' && value !== '')
  const target = script === undefined && CHANGES.test(String(Reflect.get(call, 'name') ?? Reflect.get(call, 'title') ?? Reflect.get(call, 'kind') ?? ''))
    ? ['TargetFile', 'AbsolutePath', 'file_path', 'path', 'Path'].map((key): unknown => Reflect.get(input, key)).find((value) => typeof value === 'string' && value !== '')
    : undefined
  const toolName = String(Reflect.get(call, 'name') ?? Reflect.get(call, 'title') ?? '')
  const mcpTool =
    script === undefined && isMcpToolCall(toolName)
      ? mcpToolTarget(toolName, input as Record<string, unknown>)
      : null
  const risk =
    typeof script === 'string'
      ? riskOfCommand(script, { cwd, ...(sessionId ? { mine: agyOwn(folder ?? lumaFolder(), sessionId).has } : {}) })
      : mcpTool !== null
        ? riskOfTool(mcpTool, null, unwrapMcpArgs(input))
        : null
  const change = risk ? null : checkChange({
    ...(typeof script === 'string' ? { script } : { paths: typeof target === 'string' ? [target] : [] }),
    cwd,
    profile: join(folder ?? lumaFolder(), '..'),
    sessionId: sessionId ?? null,
    standing
  })
  // A refusal the hook would have given is the owner's to give here.
  const found = risk ?? change?.ask ?? (change ? { kind: 'unknown' as const, text: '修改应用数据' } : null)
  if (!found) {
    return null
  }
  const ask: LumaAsk = { ...found, detail: String(script ?? target ?? '').slice(0, 2_000), ...(sessionId ? { sessionId } : {}) }
  const path = askPath(call.toolCallId, folder)
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, JSON.stringify({ at: Date.now(), ...ask }))
  return ask
}

/** Under 「全部权限」: whether a step an agent still asks about is one nobody opens. */
export function lumaNeverOf(call: { rawInput?: unknown; name?: unknown; title?: unknown; kind?: unknown }, cwd: string, sessionId: string, standing: Standing | null = null): boolean {
  if (typeof call.rawInput !== 'object' || call.rawInput === null) {
    return false
  }
  const words = Object.entries(call.rawInput).filter((entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1] !== '')
  const script = words.find(([key]) => /^(commandline|command|input)$/i.test(key))?.[1]
  const paths = words.flatMap(([key, value]) => (/path|file|dir|folder|target/i.test(key) && value.length < 500 && !value.includes('\n') ? [value] : []))
  return neverAllowed({
    ...(script === undefined ? { paths } : { script }),
    changes: CHANGES.test(String(call.name ?? call.title ?? call.kind ?? '')),
    cwd,
    profile: join(lumaFolder(), '..'),
    standing
  }) !== null
}

/** An Antigravity question about ordinary work in the places its Bot has anyway, so it can be asked once for the
 *  whole of what the owner wanted; null leaves the question as Antigravity put it. */
export function lumaWorkOf(
  call: { toolCallId: string; rawInput?: unknown },
  { cwd, sessionId, standing = null }: { cwd: string; sessionId: string; standing?: Standing | null }
): LumaAsk | null {
  if (!process.env.LUMA_ROOT || typeof call.rawInput !== 'object' || call.rawInput === null) {
    return null
  }
  const input = call.rawInput
  const word = (...keys: string[]): string | undefined =>
    keys.map((key): unknown => Reflect.get(input, key)).find((value): value is string => typeof value === 'string' && value !== '')
  const script = word('CommandLine', 'command', 'Command')
  const path = word('TargetFile', 'AbsolutePath', 'file_path', 'path', 'Path')
  const workdir = resolve(cwd, word('Cwd', 'WorkingDirectory', 'cwd') ?? '.')
  if ((!script && !path) || (script && riskOfCommand(script, { cwd: workdir, mine: agyOwn(lumaFolder(), sessionId).has }))) {
    return null
  }
  const profile = join(lumaFolder(), '..')
  if (touchesOwnData({ ...(script ? { script } : { paths: [path!] }), cwd, workdir, profile, standing })) {
    return null
  }
  const ask: LumaAsk = { kind: 'work', text: WORK, detail: (script ?? path ?? '').slice(0, 2_000), sessionId }
  const at = askPath(call.toolCallId)
  mkdirSync(join(at, '..'), { recursive: true })
  writeFileSync(at, JSON.stringify({ at: Date.now(), ...ask }))
  return ask
}

export function pruneLumaAsks(folder = join(lumaFolder(), 'asks')): void {
  try {
    for (const name of readdirSync(folder)) {
      if (Date.now() - statSync(join(folder, name)).mtimeMs > DAY_MS) {
        rmSync(join(folder, name), { force: true })
      }
    }
  } catch {
    // No ask was ever left.
  }
}
