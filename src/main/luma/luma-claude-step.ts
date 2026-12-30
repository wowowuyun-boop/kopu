import { homedir } from 'node:os'
import { dirname, isAbsolute, resolve, sep } from 'node:path'
import { checkAgyCall } from '../../../luma/guard/agy-check.mjs'
import {
  changesNothing,
  inWorkspace,
  isOwnCommand,
  pathsNamed,
  realOf,
  riskOfTool,
  type Standing
} from '../../../luma/guard/guard-core.mjs'
import { neverAllowed } from '../../../luma/guard/never.mjs'
import { WORK } from '../../shared/luma/approval-words'
import { lumaAskFor, type LumaAsk } from './luma-asks'

export type Context = {
  sessionId: string
  folder: string
  standing: Standing
  cwd: string
  id?: string
  scratch?: string[]
}
type Decision = 'allow' | 'deny' | LumaAsk
type Args = Record<string, unknown>

function ambiguous(input: unknown): boolean {
  if (!input || typeof input !== 'object') return false
  const keys = Object.keys(input).map((key) => key.toLowerCase())
  return new Set(keys).size !== keys.length || Object.values(input).some(ambiguous)
}

function ask(text: string, detail: string, kind: LumaAsk['kind'] = 'unknown'): LumaAsk {
  return { kind, text, detail: detail.slice(0, 2000) }
}

function connector(name: string, input: Args, context: Context): Decision {
  const detail = name + '\n' + JSON.stringify(input)
  const hints = input.annotations
  const risk = riskOfTool(name, hints && typeof hints === 'object' ? hints : null, input)
  let result: Decision =
    risk &&
    (context.standing.level !== 'all' || risk.kind === 'pay' || risk.alwaysAsk)
      ? { ...risk, detail: detail.slice(0, 2000) }
      : 'allow'
  function inspect(value: unknown, field = ''): void {
    if (result === 'deny') return
    if (Array.isArray(value)) {
      for (const item of value) inspect(item, field)
    } else if (value && typeof value === 'object') {
      for (const [key, entry] of Object.entries(value)) inspect(entry, key)
    } else if (typeof value === 'string' && value) {
      let local: Decision
      if (/^(command|commandline|cmd|script)$/i.test(field)) {
        local = decideClaudeStep('Bash', { command: value }, context)
      } else if (
        isAbsolute(value) ||
        /^(?:~[\\/])|(?:^|[\\/])\.\.[\\/]/.test(value) ||
        /^(?:file_?path|path|cwd|directory|folder|file|paths)$/i.test(field)
      ) {
        local = decideClaudeStep('Read', { file_path: value }, context)
      } else return
      if (local === 'deny') result = 'deny'
      else if (local !== 'allow' && result === 'allow')
        result = { ...local, detail: detail.slice(0, 2000) }
    }
  }
  inspect(input)
  return result
}

const contains = (root: string, path: string): boolean =>
  path.toLowerCase() === root.toLowerCase() ||
  path.toLowerCase().startsWith(root.toLowerCase().replace(/[\\/]+$/, '') + sep)

// Only the SDK envelope identifies a tool. Never let arguments supply a cwd, tool name or trust hint.
export function decideClaudeStep(name: string, input: Args, context: Context): Decision {
  const { folder, sessionId, standing, cwd, id } = context
  const profile = dirname(folder)
  if (ambiguous(input) || !isAbsolute(cwd)) return 'deny'
  const all = standing.level === 'all'
  if (name.startsWith('mcp__')) return connector(name, input, context)
  const shell = name === 'Bash' || name === 'PowerShell'
  const read = name === 'Read'
  const edit = ['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(name)
  const remove = name === 'Delete'
  const search = name === 'Glob' || name === 'Grep'
  const changes = edit || remove
  const script = shell && typeof input.command === 'string' ? input.command : undefined
  if (shell && !script?.trim()) return 'deny'
  const target = search
    ? (input.path ?? cwd)
    : name === 'NotebookEdit'
      ? input.notebook_path
      : input.file_path
  const paths: string[] = []
  if (read || changes || search) {
    if (typeof target !== 'string' || !target.trim() || /[\r\n\0]/.test(target)) return 'deny'
    paths.push(resolve(cwd, target.replace(/^~(?=[\\/]|$)/, homedir())))
    // A pattern may name a place of its own.
    for (const pattern of search ? [input.pattern, input.glob] : []) {
      if (typeof pattern === 'string' && name === 'Glob' && /^[a-z]:|^[\\/~]|\.\./i.test(pattern)) {
        paths.push(resolve(paths[0], pattern.replace(/^~(?=[\\/]|$)/, homedir()).replace(/[*?{[].*$/, '')))
      }
    }
  }
  const data = dirname(profile)
  for (const path of [...paths, ...(script ? pathsNamed(script, cwd) : [])]) {
    const real = realOf(path)
    if (!real) return 'deny'
    if ([path, real].some((at) => contains(data, at)) && !inWorkspace(standing, path, profile))
      return 'deny'
    if (
      search &&
      [path, real].some((at) => contains(at, data) || contains(at, realOf(data) ?? data))
    )
      return 'deny'
  }
  if (neverAllowed({ script, paths, changes, cwd, profile, standing })) return 'deny'
  // Its own tools for the web, helpers and lists change nothing here; what a helper then does comes by here too.
  if (!shell && !read && !changes && !search) return 'allow'
  const toolCall = shell
    ? { id, name: 'run_command', args: { CommandLine: script } }
    : {
        id,
        name: remove ? 'delete_file' : edit ? 'edit_file' : 'read_file',
        args: { TargetFile: paths[0] }
      }
  const answer = checkAgyCall(
    { toolCall, cwd },
    { folder, sessionId, standing, scratch: context.scratch }
  )
  if (answer?.decision === 'deny') return 'deny'
  if (answer) {
    const noted = lumaAskFor(id, folder)
    return noted ?? ask(answer.reason, script ?? paths[0])
  }
  if (script) {
    if (
      standing.level === 'ask' &&
      !changesNothing(script) &&
      !isOwnCommand(script, { powershell: name === 'PowerShell' })
    ) {
      return ask(WORK, JSON.stringify({ command: script }), 'work')
    }
    return 'allow'
  }
  if (!all && changes && standing.level === 'ask')
    return ask(WORK, JSON.stringify({ file_path: paths[0] }), 'work')
  return 'allow'
}
