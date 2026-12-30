// 哪些消息会出现在聊天里。只放行认识的几种，其余（工具运行、内部通知、别的助手来信）一律不显示。
import type {
  NativeChatBlock,
  NativeChatImageRefBlock,
  NativeChatMessage
} from '../../../../shared/native-chat/native-chat-types'
import { nativeChatBotNoteAskedItems } from '../../../../shared/native-chat/transcript/bot-chat/native-chat-bot-chat-rows'
import type { NativeChatBotAskedItem } from '../../../../shared/native-chat/transcript/bot-chat/native-chat-bot-chat-rows'
import type { NativeChatSettledTurns } from '../../../../shared/native-chat/transcript/turns/native-chat-turn-status'
import { isQuietBotResult, quietBotAnswer } from '../../../../shared/bot-quiet-result'
import { answeredWith, asksWhom, letterDrafts, readBotMail } from '../../../../shared/luma/bot-mail'
import type { LumaJob } from '../../../../shared/luma/luma-contract'
import type { AgentSessionFailureFact } from '../../../../shared/agent-session/failures/agent-session-failure'
import { cardsAsWords } from '../../../../shared/luma/cards/card-text'
import { handedPaths, inScratch, shownPages, writtenPaths } from '../../../../shared/luma/handed-files'
import type { LumaExchange } from '../../../../shared/luma/views'
import { readReferMarks } from '../../../../shared/luma/refer-marks'
import { LUMA_CONTINUE_MESSAGE } from '../../../../shared/luma/limit-waits'
import { SILENT_LINE } from '../../../../shared/luma/silent-line'
import { OUT_OF_MONEY } from '../../../../shared/luma/limit-facts'
import { LATE_MS, TIMER_LINE } from '../../../../shared/luma/timer-words'
import { NATIVE_CHAT_USAGE_LIMIT_CONTINUE_MESSAGE } from '../../../../shared/native-chat/transcript/continuation/native-chat-usage-limit-cut'
import { UNKNOWN, canTryAgain, canTryRawAgain, failedTurnWords, humanFailure, keylessService } from './failure-words'

export type LumaRow = LumaSpokenRow & { at: number | null }

export type LumaAgain = { label: string; text: string; images: readonly string[] }

type LumaSpokenRow =
  | { kind: 'when'; key: string }
  /** What follows was set off by the clock, not asked for just now. */
  | { kind: 'timer'; key: string; /** Its own time, when it was made up for later. */ due?: number }
  /** The account ran out; `resetsAt` when it named a time. */
  | { kind: 'limit'; key: string; resetsAt?: number }
  /** Back after a limit: Lumako's own words between the stop and what follows. */
  | { kind: 'goes-on'; key: string; text: string }
  | { kind: 'me'; key: string; message: NativeChatMessage; text: string; images: Images }
  | {
      kind: 'bot'
      key: string
      message: NativeChatMessage
      text: string
      images: Images
      /** Files this reply handed over, by path as written; shown once they are seen on disk. */
      files: readonly string[]
      /** Those of them it really wrote, so one that has gone since can say so. */
      wrote: readonly string[]
      last: boolean
      /** Its turn asked another Bot, so words that only say so have a line of their own. */
      asks?: true
      /** Bots just made or changed, to go and see, or one it proposes to make. */
      refer?: { make: string | null; open: string[] }
      /** The job whose finished work this is. */
      job?: string
    }
  | { kind: 'asked'; key: string; message: NativeChatMessage; items: readonly NativeChatBotAskedItem[] }
  | {
      kind: 'trouble'
      key: string
      text: string
      /** `failed`: it could not be done. `stopped`: the owner stopped it. `cut`: it broke off. `note`: only something to know.
       *  `told`: news of timed work, from Lumako itself. */
      how: 'failed' | 'stopped' | 'cut' | 'note' | 'told'
      /** What to say, in the owner's name, to go on from here. */
      again?: LumaAgain
      /** The model service whose key is missing. */
      keyless?: string
    }
  /** Said on a small card rather than in the box, so the chat's own record has no line for it. */
  | { kind: 'added'; key: string; title: string; text: string }
  | { kind: 'job'; key: string; job: LumaJob }
  /** How long the answer below it took, with the turn's own messages to tell its steps from. */
  | { kind: 'took'; key: string; seconds: number; messages: readonly NativeChatMessage[] }
  /** It asked another Bot for the owner. */
  | { kind: 'exchange'; key: string; exchange: LumaExchange }
  /** A question of the software's own, answered: one line where it was asked. */
  | { kind: 'decided'; key: string; line: string; yes: boolean }
  /** Another Bot's question or handed-on job: one grey line, with how this Bot answered behind it. */
  | { kind: 'mail'; key: string; who: string; how: 'question' | 'handoff'; said: string; answer: string }

type Images = readonly NativeChatImageRefBlock[]

/** A pause this long starts a new time line. */
const PAUSE_MS = 30 * 60_000

const words = (blocks: readonly NativeChatBlock[]): string =>
  blocks
    .flatMap((block) => (block.type === 'text' && !block.providerFrame ? [block.text] : []))
    .join('\n\n')
    .trim()

const imagesOf = (blocks: readonly NativeChatBlock[]): Images =>
  blocks.filter((block) => block.type === 'image-ref')

/** Words the owner typed, as opposed to a turn something else sent in their place. */
function isOwners(message: NativeChatMessage): boolean {
  return (
    message.role === 'user' &&
    !message.from &&
    !message.automationRun &&
    !message.orcaNotice &&
    !message.restartContinuation &&
    !message.agentStart &&
    !message.command
  )
}

const JOB_RESULT = /(?:^|:)luma-job(?::|%3A)(J\d+)/i
/** Legacy patrol reports left in older chats: shown as plain text. */
const LEGACY_PATROL = /(?:^|:)luma-patrol(?::|%3A)/i
/** What Orca says in the owner's place once an account is back. */
const GOES_ON: ReadonlySet<string> = new Set([LUMA_CONTINUE_MESSAGE, NATIVE_CHAT_USAGE_LIMIT_CONTINUE_MESSAGE])
const TIMER = new RegExp(`(?:^|:)${TIMER_LINE}(?::|%3A)`, 'i')
/** Luma's own word on what a turn left in memory. */
const MEMORY_NOTE = /(?:^|:)luma-note(?::|%3A)/i
const SILENT = new RegExp(`(?:^|:)${SILENT_LINE}(?::|%3A)`, 'i')
const FAILED_TURN = /turn-failure(?::|%)/i
const FILE_LINE = /^文件：(.+)$/

/** What a finished job wrote into the chat: its words, and its files one per line. */
export function jobResult(text: string): { text: string; files: string[] } {
  const lines = text.split('\n')
  return {
    text: lines.filter((line) => !FILE_LINE.test(line)).join('\n').trim(),
    files: lines.flatMap((line) => FILE_LINE.exec(line)?.[1]?.trim() ?? [])
  }
}

const bare = (text: string): string => text.replace(/[\s\p{P}\p{S}]+/gu, '').toLowerCase()
/** Whether `later` holds all of `earlier`, spacing and marks aside. */
const saysAgain = (earlier: string, later: string): boolean => {
  const said = bare(earlier)
  return said.length > 0 && bare(later).includes(said)
}

/** The same words again while nothing had come of them; once something was done, only the rest of it, so nothing is
 *  done twice. */
const goOn = (ask: { text: string; images: readonly string[] }, begun: boolean, label: string): LumaAgain =>
  begun || !(ask.text || ask.images.length > 0) ? { label, text: '刚才断了，接着做完', images: [] } : { label, ...ask }

/** The chat as the owner reads it. `working`: the newest turn is still running, so its files wait. */
export function lumaRows(
  messages: readonly NativeChatMessage[],
  working: boolean,
  settled?: NativeChatSettledTurns,
  /** Why a message was turned down before any turn, by its id. */
  refusals?: ReadonlyMap<string, AgentSessionFailureFact>
): LumaRow[] {
  const rows: LumaRow[] = []
  let shownAt: number | null = null
  let written: string[] = []
  let opener: string | null = null
  let drafts: string[] = []
  /** Pages the turn at hand showed in its words. */
  let pages: string[] = []
  /** The letter the turn at hand answers: nothing said in it is for the owner. */
  let mail: Extract<LumaRow, { kind: 'mail' }> | null = null
  /** What the owner said that the turn at hand answers, and whether anything has come of it. */
  let ask: { text: string; images: readonly string[] } | null = null
  let begun = false
  /** The turn at hand asked another Bot. */
  let asks = false
  /** A timer went off; shown only once the Bot has something to say about it. */
  let timer: Extract<LumaRow, { kind: 'timer' }> | null = null
  let onTime = false
  const stamp = (message: NativeChatMessage): void => {
    const at = message.timestamp
    if (at !== null && (shownAt === null || at - shownAt > PAUSE_MS)) {
      rows.push({ kind: 'when', key: `when:${message.id}`, at })
    }
    shownAt = at ?? shownAt
  }
  const closeTurn = (): void => {
    const at = rows.findLastIndex((row) => row.kind !== 'when')
    const row = rows[at]
    if (row?.kind === 'bot' && row.files.length === 0) {
      const nameOf = (path: string): string => path.split(/[\\/]/).pop()?.toLowerCase() ?? ''
      const letters = new Set(drafts.map(nameOf))
      const said = cardsAsWords(row.text)
      const kept = (paths: readonly string[]): string[] =>
        paths.filter((path) => !letters.has(nameOf(path)) && (!inScratch(path) || said.toLowerCase().includes(nameOf(path))))
      const files = kept(handedPaths(said, written, pages))
      rows[at] = { ...row, last: true, files, wrote: kept(written.filter((path) => !pages.includes(nameOf(path)))) }
    }
    const ended = opener ? settled?.get(opener)?.verdict : undefined
    if (ended === 'cancellation' || ended === 'interruption') {
      const stopped = ended === 'cancellation'
      // Closed halfway, it is told twice over: broken off says it better than not done.
      const last = rows.at(-1)
      if (!stopped && last?.kind === 'trouble' && last.how === 'failed' && last.text === UNKNOWN) {
        rows.pop()
      }
      rows.push({
        kind: 'trouble',
        key: `stopped:${opener}`,
        at: shownAt,
        text: stopped ? '已停止' : '回复中断',
        how: stopped ? 'stopped' : 'cut',
        ...(ask ? { again: stopped ? { label: '继续', text: '接着说', images: [] } : goOn(ask, begun, '继续') } : {})
      })
    }
    written = []
    opener = null
    drafts = []
    pages = []
    mail = null
    ask = null
    begun = false
    asks = false
    timer = null
  }
  for (const message of messages) {
    const at = message.timestamp
    if (message.botItemNote) {
      const items = nativeChatBotNoteAskedItems(message.botItemNote)
      if (items.length > 0) {
        stamp(message)
        rows.push({ kind: 'asked', key: message.id, at, message, items })
      }
      continue
    }
    const text = words(message.blocks)
    const images = imagesOf(message.blocks)
    if (message.role === 'user') {
      closeTurn()
      opener = message.id
      const run = message.automationRun
      const due = run?.trigger === 'scheduled' ? run.scheduledFor : undefined
      const late = due !== undefined && at !== null && at - due > LATE_MS
      // A one-time reminder that comes on time speaks for itself; when nothing came of it, its line says what it was.
      onTime = Boolean(run?.wait) && !late
      if (run?.trigger === 'scheduled') {
        timer = { kind: 'timer', key: `timer:${message.id}`, at: late ? at : (due ?? at), ...(late ? { due } : {}) }
      }
      if (GOES_ON.has(text)) {
        const stop = rows.at(-1)
        rows.push({ kind: 'goes-on', key: message.id, at, text: stop?.kind === 'limit' && stop.resetsAt === undefined ? '正在重试' : '额度已恢复，正在继续' })
        shownAt = at ?? shownAt
        continue
      }
      const letter = readBotMail(message.from, text)
      if (letter && letter.kind !== 'answer') {
        mail = { kind: 'mail', key: message.id, at, who: letter.who, how: letter.kind, said: letter.said, answer: '' }
        rows.push(mail)
        opener = null
        continue
      }
      if (isOwners(message) && (text || images.length > 0)) {
        stamp(message)
        rows.push({ kind: 'me', key: message.id, at, message, text, images })
        ask = { text, images: images.flatMap(({ path }) => path ?? []) }
      }
      const refused = isOwners(message) || message.orcaNotice === 'bot-created' ? refusals?.get(message.id) : undefined
      const why = refused ? humanFailure(refused) : null
      const above = rows.at(-1)
      if (refused && why && !(above?.kind === 'trouble' && above.text === why)) {
        rows.push({
          kind: 'trouble',
          key: `refused:${message.id}`,
          at,
          text: why,
          how: 'failed',
          ...(ask && canTryAgain(refused) ? { again: goOn(ask, false, '重试') } : {})
        })
      }
      continue
    }
    const job = JOB_RESULT.exec(message.id)?.[1]
    if (job) {
      closeTurn()
      // Handed over twice with nothing said in between: only the newer one counts.
      const before = rows.findLastIndex((row) => row.kind === 'bot' && row.job === job)
      if (before >= 0 && !rows.slice(before).some((row) => row.kind === 'me')) {
        rows.splice(before, 1)
      }
      stamp(message)
      const result = jobResult(text)
      rows.push({
        kind: 'bot',
        key: message.id,
        at,
        message,
        images,
        last: true,
        job,
        wrote: result.files,
        ...result
      })
      continue
    }
    if (LEGACY_PATROL.test(message.id)) {
      if (text) {
        stamp(message)
        rows.push({ kind: 'bot', key: message.id, at, message, text, images: [], files: [], wrote: [], last: true })
      }
      continue
    }
    if (TIMER.test(message.id)) {
      closeTurn()
      stamp(message)
      rows.push({ kind: 'trouble', key: message.id, at, text, how: 'told' })
      continue
    }
    if (SILENT.test(message.id)) {
      closeTurn()
      const who = /^(.+?)(?:没回话|那边出错了|未回复，|处理失败，)/.exec(text)?.[1]
      rows.push({
        kind: 'trouble',
        key: message.id,
        at,
        text,
        how: who ? 'failed' : 'note',
        ...(who ? { again: { label: '重试', text: `再问${who}一次`, images: [] } } : {})
      })
      continue
    }
    if (message.role === 'system') {
      const failure = message.blocks.find((block) => block.type === 'text' && block.failure)
      const said =
        failure?.type === 'text' && failure.failure
          ? humanFailure(failure.failure)
          : FAILED_TURN.test(message.id)
            ? failedTurnWords(text)
            : MEMORY_NOTE.test(message.id)
              ? text
              : null
      const last = rows.at(-1)
      if (mail) {
        mail.answer ||= said ?? ''
        continue
      }
      const fact = failure?.type === 'text' ? failure.failure : undefined
      const broke = fact?.usageLimit?.resetsAt === undefined && (fact?.usageLimit?.window === 'credits' || OUT_OF_MONEY.test(fact?.detail?.text ?? ''))
      if (fact?.kind === 'usageLimitReached' && !broke) {
        // Tried again and still out: one card says it, not a ladder of them.
        while (rows.at(-1)?.kind === 'goes-on' && rows.at(-2)?.kind === 'limit') {
          rows.splice(-2)
        }
        if (timer) {
          rows.push(timer)
          timer = null
        }
        if (rows.at(-1)?.kind !== 'limit') {
          const resetsAt = fact.usageLimit?.resetsAt
          rows.push({ kind: 'limit', key: message.id, at, ...(resetsAt === undefined ? {} : { resetsAt }) })
        }
        continue
      }
      if (said && (timer || !(last?.kind === 'trouble' && last.text === said))) {
        if (timer) {
          rows.push(timer)
          timer = null
        }
        const again =
          failure?.type === 'text' && failure.failure ? canTryAgain(failure.failure) : FAILED_TURN.test(message.id) && canTryRawAgain(text)
        const keyless = fact?.kind === 'notSignedIn' ? keylessService(fact.detail?.text) : undefined
        const onlyNote = failure?.type === 'text' ? failure.failure?.kind === 'sessionNotRestored' : !FAILED_TURN.test(message.id)
        rows.push({
          kind: 'trouble',
          key: message.id,
          at,
          text: said,
          how: onlyNote ? 'note' : 'failed',
          ...(keyless ? { keyless } : {}),
          ...(ask && again ? { again: goOn(ask, begun, '重试') } : {})
        })
      }
      continue
    }
    begun ||= text !== '' || message.blocks.some(({ type }) => type === 'tool-call')
    for (const block of message.blocks) {
      if (block.type === 'tool-call') {
        written.push(...writtenPaths(block))
        drafts.push(...letterDrafts(block.input))
        if (!asks && asksWhom(block.input)) {
          asks = true
          const before = rows.at(-1)
          if (before?.kind === 'bot' && before.key !== message.id && !before.last) {
            rows[rows.length - 1] = { ...before, asks: true }
          }
        }
        const answer = mail ? answeredWith(block.input) : null
        if (mail && answer) {
          mail.answer = answer
        }
      }
    }
    if (mail) {
      if (message.role === 'assistant' && text && !isQuietBotResult(text) && !mail.answer) {
        mail.answer = cardsAsWords(readReferMarks(text).text)
      }
      continue
    }
    if (message.role === 'assistant' && !(text && isQuietBotResult(text)) && (text || images.length > 0)) {
      if (timer) {
        if (!onTime) {
          // Its line says the time already.
          rows.push(timer)
          shownAt = at ?? shownAt
        }
        timer = null
      }
      const spoken = quietBotAnswer(text, { botAnswer: true, streaming: working && message === messages.at(-1), inAutomationTurn: false, inActingTurn: true }).words.trim()
      if (!spoken && images.length === 0) {
        continue
      }
      stamp(message)
      const marks = readReferMarks(spoken)
      pages.push(...shownPages(text))
      // An answer given, then given again after writing something down: only the later one stays.
      const before = rows.findLastIndex((row) => row.kind === 'bot' || row.kind === 'me')
      const earlier = rows[before]
      if (earlier?.kind === 'bot' && !earlier.last && !earlier.job && earlier.images.length === 0 && saysAgain(earlier.text, marks.text)) {
        rows.splice(before, 1)
      }
      rows.push({
        kind: 'bot',
        key: message.id,
        at,
        message,
        text: marks.text,
        images,
        files: [],
        wrote: [],
        last: false,
        ...(asks ? { asks: true as const } : {}),
        ...(marks.open.length > 0 || marks.make ? { refer: { make: marks.make, open: marks.open } } : {})
      })
    }
  }
  if (!working) {
    closeTurn()
  }
  return rows
}
