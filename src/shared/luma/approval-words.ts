// What an approval asks the owner, in one Chinese sentence: the chat's own question and a job card's read the same.
const fileOf = (path: string): string => path.split(/[\\/]/).pop() ?? path

/** Turns a full Windows/UNC folder path into just its folder name for the question line; root drives stay as-is. */
const shortFolderOf = (path: string): string => {
  const trimmed = path.replace(/[\\/]+$/, '')
  if (/^[A-Za-z]:$/.test(trimmed)) {
    return `${trimmed}\\`
  }
  const tail = trimmed.split(/[\\/]/).pop()
  return tail || path
}

/** Replaces full paths inside 「…」 with only the folder name, returning the full addresses for 「查看详情」. */
function shortenGuardedPaths(text: string): { text: string; fullPaths: string[] } {
  const fullPaths: string[] = []
  const next = text.replace(/「((?:[A-Za-z]:[\\/]|\\\\)[^」]*)」/g, (_all, full: string) => {
    fullPaths.push(full)
    return `「${shortFolderOf(full)}」`
  })
  return { text: next, fullPaths }
}

const CHINESE = /[\u4e00-\u9fff]/

/** Some agents hand over the whole call as JSON; only its command and its reason mean anything here. */
function readCall(detail: string | undefined): { command?: string; path?: string; why?: string } {
  try {
    const call: unknown = JSON.parse(detail ?? '')
    if (typeof call !== 'object' || call === null) {
      return {}
    }
    const word = (...keys: string[]): string | undefined => {
      const found = keys.map((key) => (call as Record<string, unknown>)[key]).find(Boolean)
      return Array.isArray(found) ? found.join(' ') : typeof found === 'string' ? found : undefined
    }
    return {
      command: word('command', 'cmd', 'script'),
      path: word('file_path', 'filePath', 'path'),
      why: word('justification', 'reason', 'description')
    }
  } catch {
    return {}
  }
}

export type LumaApprovalWords = {
  ask: string
  /** The bot's own reason, when it gave one the owner can read. */
  why: string | null
  /** The exact thing a yes covers. */
  detail: string | null
  /** Deleting, paying or sending something out: holding off is the safer press. */
  careful?: boolean
  /** The two buttons. */
  yes: string
  no: string
}

/** The guard's own words, which other parts tell its questions apart by, as the owner reads them. */
const FORMAL: readonly [RegExp, string][] = [
  [/^要改你电脑上的?/, '修改本机'],
  [/^要在这个聊天里写入当前工作区$/, '在本次对话中修改工作区文件'],
  [/^可能要花钱$/, '执行可能产生费用的操作'],
  [/^要删除或丢掉已有内容$/, '删除或清除已有内容'],
  [/^要另开一个不受检查的帮手$/, '启动不受权限检查的子任务'],
  [/^要往开着的终端里打字$/, '向已打开的终端输入内容'],
  [/^要把内容发到外面$/, '对外发送内容'],
  [/^要操作你电脑上开着的软件$/, '操作本机正在运行的程序'],
  [/^要改这台电脑的权限或系统设置$/, '修改本机权限或系统设置'],
  [/^要改 /, '修改 '],
  [/^要/, '']
]
const formal = (words: string): string => {
  const found = FORMAL.find(([said]) => said.test(words))
  return found ? words.replace(found[0], found[1]) : words
}

/** The guard's word for work in the places a Bot has anyway: one yes covers the rest of this turn. */
export const WORK = '这件事要动手建文件、运行程序'

/** How the work is arranged behind the chat, which means nothing to the owner. */
const INSIDE = /\borca\b|\bworker|\bruntime\b|sandbox|沙箱|运行时|人手（|工人|协调者|派发/i

const PLAIN = { yes: '允许', no: '拒绝' }

/** What an approval asks, in the owner's words. */
export function approvalWords(approval: {
  toolName?: string
  title: string
  blockedPath?: string
  detail?: string
  description?: string
  decisionReason?: string
}): LumaApprovalWords {
  const tool = approval.toolName ?? approval.title
  const call = readCall(approval.detail)
  const guarded = approval.decisionReason?.trim()
  const reason = [call.why, approval.description].find(
    (words) => words && CHINESE.test(words) && !INSIDE.test(words)
  )
  const why = reason?.trim() || null
  if (guarded === WORK) {
    return { ask: '是否允许本次任务创建文件和运行程序？', why, detail: call.command ?? call.path ?? null, yes: '允许本次任务', no: '拒绝' }
  }
  if (guarded && CHINESE.test(guarded)) {
    const { text: shortAsk, fullPaths } = shortenGuardedPaths(guarded)
    const baseDetail = call.command ?? (approval.detail?.trim() || null)
    const missingPaths = fullPaths.filter((p) => !baseDetail || !baseDetail.includes(p))
    const detail =
      missingPaths.length > 0
        ? baseDetail
          ? `${missingPaths.join('\n')}\n${baseDetail}`
          : missingPaths.join('\n')
        : baseDetail
    return {
      ask: `是否允许${formal(shortAsk.replace(/[。？?]$/, ''))}？`,
      why: null,
      detail,
      careful: true,
      ...PLAIN
    }
  }
  const detail =
    call.command ??
    call.path ??
    (approval.detail?.trim() || approval.blockedPath || approval.description?.trim() || null)
  if (call.command || /bash|shell|pwsh|command|exec|terminal|run/i.test(tool)) {
    return { ask: '是否允许在本机运行程序？', why, detail, ...PLAIN }
  }
  const path = approval.blockedPath ?? call.path
  if (path || /edit|write|patch|create|file/i.test(tool)) {
    return {
      ask: path
        ? `是否允许修改文件「${fileOf(path)}」？`
        : '是否允许修改本机文件？',
      why,
      detail,
      ...PLAIN
    }
  }
  if (/web|fetch|search|browser/i.test(tool)) {
    return { ask: '是否允许联网搜索？', why, detail, ...PLAIN }
  }
  return { ask: '是否允许继续操作？', why, detail: detail ?? approval.title, ...PLAIN }
}
