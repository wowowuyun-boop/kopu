// Bot 做的每一步，说成主人看得懂的一句：网址只留域名，文件只留文件名，命令和密钥一律不出现。
import { redactBotText, withoutUnsafeText } from '../../../../shared/bots/bot-text-scan'
import { redactLocalPaths } from '../../../../shared/connectors/slack-local-paths'
import { asksWhom } from '../../../../shared/luma/bot-mail'
import { normalizeNativeChatTaskList, type NativeChatTask } from '../../../../shared/native-chat/input/task-lists/native-chat-task-list'
import { projectNativeChatTaskListFrame, removedTaskListPlanId } from '../../../../shared/native-chat/input/task-lists/native-chat-task-list-frames'
import type { NativeChatMessage, NativeChatToolCallBlock } from '../../../../shared/native-chat/native-chat-types'
import { nativeChatToolCategory } from '../../../../shared/native-chat/tools/native-chat-tool-icon'
import type { NativeChatSettledTurns } from '../../../../shared/native-chat/transcript/turns/native-chat-turn-status'

export type StepKind = 'page' | 'search' | 'find' | 'read' | 'write' | 'skill' | 'card' | 'image' | 'ask' | 'recall' | 'reply' | 'delegate' | 'browse' | 'plan' | 'other'
export type Step = {
  kind: StepKind
  /** What it was done to, fit to be shown. */
  name?: string
  /** The same page or file again is not another one. Never shown. */
  same?: string
}

const QUERY_CHARS = 24
const NAME_CHARS = 30

const PAGE_ADDRESS = /https?:\/\/[^\s"'<>`，。；、）]+/gi
/** What still looks like a place on the disk once the known shapes were cut down. */
const PLACE = /[a-z]:[\\/]|\\|(?:^|[\s"'(:：=])~?\/[^\s/]+\//i

function hostOf(address: string): string | null {
  try {
    const { protocol, hostname } = new URL(address)
    return /^https?:$/.test(protocol) && hostname ? hostname.replace(/^www\./, '') : null
  } catch {
    return null
  }
}

const clip = (text: string, most: number): string => {
  const letters = [...text]
  return letters.length > most ? `${letters.slice(0, most - 1).join('').trimEnd()}…` : text
}

/** Free words of the Bot's, or nothing when they may hold a secret or a place on the disk. */
function shown(text: string, most = QUERY_CHARS): string | null {
  const plain = withoutUnsafeText(text).replace(PAGE_ADDRESS, (address) => hostOf(address) ?? '').replace(/\s+/g, ' ').trim()
  const { text: kept, leftOut } = redactBotText(plain)
  const words = redactLocalPaths(kept)
  return leftOut > 0 || !words || PLACE.test(words) ? null : clip(words, most)
}

/** A file's own name; its ending stays readable when it is long. */
function fileName(path: string): string | null {
  const last = withoutUnsafeText(path).split(/[\\/]/).findLast((part) => part.trim())?.trim()
  // A preview cut short, or a count of files, names none.
  if (!last || last.endsWith('…') || /^\d+ files?$/.test(last) || /^[a-z]:$/i.test(last) || redactBotText(last).leftOut > 0) {
    return null
  }
  const letters = [...last]
  return letters.length > NAME_CHARS ? `${letters.slice(0, 18).join('')}…${letters.slice(-10).join('')}` : last
}

/** A status row keeps only a line of what the tool was given, so that is read too. */
function fieldsOf(input: unknown): { fields: Record<string, unknown>; line: string } {
  if (typeof input === 'string') {
    try {
      const read: unknown = JSON.parse(input)
      if (typeof read === 'object' && read !== null) {
        return { fields: read as Record<string, unknown>, line: '' }
      }
    } catch {
      // Not the whole of it, or only words.
    }
    return { fields: {}, line: input.trim() }
  }
  return { fields: typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : {}, line: '' }
}

function first(fields: Record<string, unknown>, names: readonly string[]): string | null {
  for (const name of names) {
    const value = fields[name]
    if (typeof value === 'string' && value.trim()) {
      return value.trim()
    }
  }
  return null
}

const PATHS = ['file_path', 'filePath', 'path', 'notebook_path', 'target_file', 'TargetFile', 'AbsolutePath']
const COMMANDS = ['command', 'cmd', 'CommandLine']
const PATCHED = /^\*\*\* (?:Add|Update|Delete) File: (.+)$/m

function commandOf(fields: Record<string, unknown>, line: string): string {
  return COMMANDS.flatMap((name) => fields[name] ?? []).filter((part) => typeof part === 'string').join('\n') || line
}

const RECALLS = /\borca(?:\.cmd|\.exe)?\s+luma\s+recall\b/
const ANSWERS = /\borca(?:\.cmd|\.exe)?\s+orchestration\s+reply\b/
const SKILL_TOOL = /(?:^|[_\s-])skills?(?:$|[_\s-])/i
const SKILL_FILE = /\bSKILL\.md\b/i
/** A page in the chat's own scratch folder is what it draws for the chat (`nativeChatScratchFolderFor`). */
const CARD = /(?:[\\/]chat-scratch[\\/]|ORCA_CHAT_SCRATCH_DIR)[^"'\n]*\.html?\b/i

const SKILL: Step = { kind: 'skill' }
const CARD_STEP: Step = { kind: 'card' }

function pageStep(address: string | null): Step {
  const name = address ? hostOf(address) : null
  return name ? { kind: 'page', name, same: address!.replace(/#.*$/, '') } : { kind: 'page' }
}

function webStep(tool: string, fields: Record<string, unknown>, line: string): Step {
  const action = typeof fields.action === 'object' && fields.action !== null ? (fields.action as Record<string, unknown>) : {}
  const address = first(fields, ['url', 'Url', 'uri']) ?? first(action, ['url']) ?? (/^https?:/i.test(line) ? line : null)
  if (address) {
    return pageStep(address)
  }
  if (/browser|navigate/i.test(tool)) {
    return { kind: 'browse' }
  }
  if (/fetch|url/i.test(tool)) {
    return pageStep(null)
  }
  return { kind: 'search' }
}

function commandStep(name: string, input: unknown, command: string): Step {
  const who = asksWhom(input)
  if (who) {
    const asked = shown(who)
    return { kind: 'ask', ...(asked ? { name: asked } : {}) }
  }
  if (RECALLS.test(command)) {
    return { kind: 'recall' }
  }
  if (ANSWERS.test(command)) {
    return { kind: 'reply' }
  }
  if (nativeChatToolCategory(name, undefined, input) === 'browser') {
    const address = command.match(PAGE_ADDRESS)?.[0]
    return address ? pageStep(address) : { kind: 'browse' }
  }
  if (SKILL_FILE.test(command)) {
    return SKILL
  }
  if (CARD.test(command)) {
    return CARD_STEP
  }
  return { kind: 'other' }
}

function fileStep(kind: 'read' | 'write', fields: Record<string, unknown>, line: string): Step {
  const patch = [line, ...Object.values(fields)].flatMap((value) => (typeof value === 'string' ? (PATCHED.exec(value)?.[1] ?? []) : []))[0]
  const path = first(fields, PATHS) ?? patch ?? (/[\n{]|^\*\*\*/.test(line) ? '' : line)
  if (SKILL_FILE.test(path) && kind === 'read') {
    return SKILL
  }
  if (CARD.test(path) && kind === 'write') {
    return CARD_STEP
  }
  const name = path ? fileName(path) : null
  return name ? { kind, name, same: path.replaceAll('\\', '/').toLowerCase() } : { kind }
}

/** A step in an app behind Composio, whose own names would read as a search or a page. */
const APP_STEP = /COMPOSIO_(?:SEARCH_TOOLS|GET_TOOL_SCHEMAS|MULTI_EXECUTE_TOOL)/i

export function readStep({ name, input }: Pick<NativeChatToolCallBlock, 'name' | 'input'>): Step {
  const { fields, line } = fieldsOf(input)
  if (APP_STEP.test(`${name} ${typeof input === 'string' ? input : (JSON.stringify(input) ?? '')}`)) {
    return { kind: 'other' }
  }
  if (SKILL_TOOL.test(name)) {
    return SKILL
  }
  if (/web|url|browser|navigate|google/i.test(name)) {
    return webStep(name, fields, line)
  }
  if (/^mcp__/i.test(name)) {
    return { kind: 'other' }
  }
  if (/todo|plan|^update_steps$/i.test(name)) {
    return { kind: 'plan' }
  }
  if (/agent|delegate|^task$/i.test(name)) {
    return { kind: 'delegate' }
  }
  if (/^(?:list|ls)/i.test(name)) {
    return { kind: 'find' }
  }
  if (/^(?:read|view|open|cat)/i.test(name)) {
    return fileStep('read', fields, line)
  }
  if (/image|picture|draw/i.test(name)) {
    return { kind: 'image' }
  }
  if (/write|create|save|edit|patch|replace|^diff$/i.test(name)) {
    return fileStep('write', fields, line)
  }
  if (/glob|grep|find|search/i.test(name)) {
    return { kind: 'find' }
  }
  return /bash|shell|pwsh|exec|command|terminal|run/i.test(name)
    ? commandStep(name, input, commandOf(fields, line))
    : { kind: 'other' }
}

const read = new WeakMap<NativeChatToolCallBlock, Step>()
export function stepOf(call: NativeChatToolCallBlock): Step {
  const known = read.get(call) ?? readStep(call)
  read.set(call, known)
  return known
}

/** `before` and `after` are quiet; `what` is the number, or the one thing's name. */
export type StepLine = { key: string; before: string; what: string; after: string }

const COUNTED: Record<StepKind, readonly [string, string]> = {
  page: ['查看网页', '个'],
  search: ['搜索', '次'],
  find: ['查找文件', '次'],
  read: ['读取', '个文件'],
  write: ['写入', '个文件'],
  skill: ['查看技能', '次'],
  card: ['生成卡片', '张'],
  image: ['生成图片', '张'],
  ask: ['询问其他 Bot', '次'],
  recall: ['查询记录', '次'],
  reply: ['回复', '次'],
  delegate: ['分派任务', '项'],
  browse: ['操作网页', '次'],
  plan: ['', ''],
  other: ['其他操作', '次']
}
const NAMED: Partial<Record<StepKind, string>> = { page: '查看', read: '读取', write: '写入', ask: '询问' }

const callsOf = (messages: readonly NativeChatMessage[]): NativeChatToolCallBlock[] =>
  messages.flatMap(({ blocks }) => blocks.filter((block) => block.type === 'tool-call'))

export const MOST_LINES = 5

/** What was done, the same kinds together, in the order they were first done. `partial`: earlier steps are not at hand. */
export function stepLines(messages: readonly NativeChatMessage[], { most = MOST_LINES, partial = false } = {}): StepLine[] {
  const failed = new Set(
    messages.flatMap(({ blocks }) => blocks.flatMap((block) => (block.type === 'tool-result' && block.isError && block.callId ? [block.callId] : [])))
  )
  const kinds = new Map<StepKind, { names: Set<string>; count: number; same: Set<string> }>()
  for (const call of callsOf(messages)) {
    const step = stepOf(call)
    if (step.kind === 'plan' || call.state === 'running' || call.state === 'failed' || (call.callId && failed.has(call.callId))) {
      continue
    }
    const group = kinds.get(step.kind) ?? { names: new Set(), count: 0, same: new Set() }
    kinds.set(step.kind, group)
    if (step.same === undefined || !group.same.has(step.same)) {
      group.count += 1
      if (step.same !== undefined) {
        group.same.add(step.same)
      }
    }
    group.names.add(step.name ?? '')
  }
  const entries = [...kinds].filter(([kind]) => kind !== 'other')
  let rest = kinds.get('other')?.count ?? 0
  // The last line takes in whatever has no line of its own.
  if (entries.length + (rest > 0 ? 1 : 0) > most) {
    rest += entries.splice(most - 1).reduce((sum, [, { count }]) => sum + count, 0)
  }
  const more = partial ? '以上' : ''
  const lines = entries.map(([kind, { names, count }]): StepLine => {
    const [name] = names
    const verb = NAMED[kind]
    return verb && name && names.size === 1 && !partial && (count === 1 || kind === 'ask')
      ? { key: kind, before: verb, what: name, after: '' }
      : { key: kind, before: COUNTED[kind][0], what: String(count), after: COUNTED[kind][1] + more }
  })
  return rest > 0 ? [...lines, { key: 'other', before: COUNTED.other[0], what: String(rest), after: COUNTED.other[1] + more }] : lines
}

export type PlanPlace = { at: number; total: number; title: string | null }

const isOpen = ({ status }: NativeChatTask): boolean => status === 'pending' || status === 'in_progress'

/** Where the Bot is in the list it made itself; null without one, or once all of it is done. */
export function planPlace(messages: readonly NativeChatMessage[]): PlanPlace | null {
  let tasks: readonly NativeChatTask[] = []
  for (const message of messages) {
    if (removedTaskListPlanId(message)) {
      tasks = []
    }
    for (const call of callsOf([projectNativeChatTaskListFrame(message)])) {
      const list = call.state === 'failed' ? null : normalizeNativeChatTaskList(call.name.replace(/^todo_write$/i, 'TodoWrite'), call.input)
      tasks = list?.tasks ?? tasks
    }
  }
  const doing = tasks.findIndex(({ status }) => status === 'in_progress')
  const at = doing === -1 ? tasks.findIndex(isOpen) : doing
  return at === -1 ? null : { at: at + 1, total: tasks.length, title: shown(tasks[at]!.content) }
}

/** The running turn's own messages, and whether its beginning is out of reach. */
export function runningTurn(messages: readonly NativeChatMessage[], settled: NativeChatSettledTurns): { messages: readonly NativeChatMessage[]; whole: boolean } {
  // A turn still running has its place among the timed ones, with no time yet; words added halfway have none.
  const opened = messages.findLastIndex(({ id, role }) => role === 'user' && settled.get(id) === null)
  const at = opened === -1 ? messages.findLastIndex(({ role }) => role === 'user') : opened
  return { messages: messages.slice(at + 1), whole: at !== -1 }
}

const two = (value: number): string => String(value).padStart(2, '0')

export function tookWords(seconds: number): string {
  const [hours, minutes, rest] = [Math.floor(seconds / 3600), Math.floor((seconds % 3600) / 60), Math.floor(seconds % 60)]
  if (hours > 0) {
    return `${hours} 小时 ${two(minutes)} 分 ${two(rest)} 秒`
  }
  return minutes > 0 ? `${minutes} 分 ${two(rest)} 秒` : `${rest} 秒`
}
