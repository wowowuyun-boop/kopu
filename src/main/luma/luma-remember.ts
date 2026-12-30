// After each of the owner's turns: what the Bot wrote in its memory is made to match what it told the owner.
// A claimed "记下了" with nothing written is written now, or said plainly to have failed; what was said for one
// Bot alone is marked so; a password never stays.
import { readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  botMemoryChange,
  botMemoryFactKeys,
  botMemoryLineKey,
  parseBotMemoryFacts
} from '../../shared/bot-memory-lines'
import type { Bot } from '../../shared/bot-types'
import { pointedTo } from '../../shared/luma/refer-marks'
import { isDutyHeading } from '../../shared/luma/bot-duty'
import { botHomeFolder } from '../bots/bot-home'
import { writeInChat } from '../bots/bot-chat-status-line'
import type { TurnEndedRows } from '../native-chat/agent-session-wire/structured-agent-session-turn-context'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { addFactFrom, ALONE_LABEL, keepAlone, keepCopies } from './luma-private'
import { firstBots } from './luma-first-bots'
import { turnOf } from './luma-mail'
import { othersLines } from './luma-recall'
import { noteOffer } from './luma-repeats'
import { looksSecret } from './luma-secrets'
import { onSoulSaved } from './luma-soul'
import { talliedFrom } from './luma-tally'
import { aloneOnly, claimsNoted, dayText, daysNamed, saidAlone, sharedPart, wordsOf } from './luma-words'

/** A line the interface shows under the reply; `chat-rows.ts` knows it by this start. */
export const NOTE_LINE = 'luma-note'
const OWNER_CHARS = 300

type Heard = { botId: string; text: string; memory: string; soul: string; topics: Map<string, string>; ended?: true; /** Its duty or rules were changed meanwhile, which is what 「记下了」 then speaks of. */ soulSaved?: true }
const heard = new Map<string, Heard>()
onSoulSaved((botId, soul) => {
  heard.forEach((turn) => {
    if (turn.botId === botId) {
      turn.soul = soul
      turn.soulSaved = true
    }
  })
})
/** What each chat's last turn wrote down, which "这个只跟你说" may be about. */
const lastWritten = new Map<string, string[]>()

const read = (path: string): Promise<string> => readFile(path, 'utf8').catch(() => '')

async function topicsOf(folder: string): Promise<Map<string, string>> {
  const names = (await readdir(join(folder, 'memory')).catch(() => [])).filter((name) => name.endsWith('.md'))
  return new Map(
    await Promise.all(names.map(async (name) => [name, await read(join(folder, 'memory', name))] as const))
  )
}

/** The owner's words as this turn starts, with the memory they find. */
export async function hearOwner(sessionId: string, bot: Bot, text: string): Promise<void> {
  const folder = botHomeFolder(bot)
  const [memory, soul, topics] = await Promise.all([
    read(join(folder, 'MEMORY.md')),
    read(join(folder, 'SOUL.md')),
    topicsOf(folder)
  ])
  heard.delete(sessionId)
  heard.set(sessionId, { botId: bot.id, text, memory, soul, topics })
  if (heard.size > 500) {
    heard.delete(heard.keys().next().value ?? '')
  }
}

/** Whether the turn now ending was for this Bot alone; Orca marks its new lines so. */
export const heardAlone = (sessionId: string): boolean => saidAlone(heard.get(sessionId)?.text ?? '')

const PERSONAL =
  /\d{4}-\d{1,2}-\d{1,2}|\d+\s*月\s*\d+\s*[日号]|\d\s*(元|块|万|％|%)|预算\s*(是|为|改|:|：)?\s*\d|生日|电话|手机|地址|住在|家人|老婆|老公|孩子|(叫|称呼)(我|他|她|主人)|主人(姓|叫|喜欢|讨厌|习惯|的(名字|称呼|预算|行程|习惯|生日))/

/** Words that tell something of the owner's own life. */
export const isPersonal = (text: string): boolean => PERSONAL.test(text)

/** The owner's own matters a turn wrote into SOUL.md, which others may one day be shown; and it without them. */
export function personalIn(before: string, now: string): { soul: string; facts: string[] } {
  const had = new Set(before.split(/\r?\n/))
  const facts: string[] = []
  let heading = ''
  const kept = now.split('\n').filter((raw) => {
    const line = raw.trimEnd()
    heading = /^##\s+(.+)$/.exec(line)?.[1] ?? heading
    // Its duty is the owner's to word, whatever it names.
    if (had.has(line) || line.startsWith('#') || isDutyHeading(heading) || !PERSONAL.test(line)) {
      return true
    }
    facts.push(line.replace(/^\s*[-*]\s+/, '').trim())
    return false
  })
  return { soul: kept.join('\n'), facts }
}

/** The owner's own sentence as a fact, with the days it names spelled out. */
export function factFrom(text: string, now: Date): string {
  const line = text.replace(/\s+/g, ' ').trim().slice(0, OWNER_CHARS)
  const days = daysNamed(line, now).map(([words, date]) => `${words}＝${date}`)
  return `主人说：${line}${days.length > 0 ? `（${days.join('，')}）` : ''}`
}

/** The owner changing something said before: a budget, a day, a plan. */
const CHANGED = /改(成|为|到|回)|换成|(推迟|提前|挪|延)到|定在|按(照)?原来|还是原来/
/** Left to another Bot the owner may never go and tell, so it is kept here too. */
const passedOnly = (said: string, reply: string): boolean =>
  said.length <= 60 && CHANGED.test(said) && !/[?？吗]\s*$/.test(said) && pointedTo(reply).length > 0

/** `factFrom`, with the number the Bot understood when the owner named none (「还是按原来的」). */
function changedFact(said: string, reply: string, now: Date): string {
  const fact = factFrom(said, now)
  const understood = /\d/.test(said) ? '' : (reply.split(/[。\n]/).find((part) => /\d/.test(part)) ?? '').trim()
  return understood ? `${fact}（就是：${understood.slice(0, 60)}）` : fact
}

export type MemoryFix = {
  /** MEMORY.md as it should be. */
  text: string
  added: string[]
  /** Lines taken over from another Bot's memory. */
  copied: string[]
  secrets: number
  /** Why a claimed note could not be written, for the owner. */
  failed: string | null
}

/** What this turn left in MEMORY.md, put right; pure, so it is tested without a chat. */
export function putRight(
  file: string,
  turn: {
    said: string
    reply: string
    before: string
    topicsChanged: boolean
    last: readonly string[]
    /** Other Bots' lines this chat has read. */
    others?: readonly string[]
    /** What was passed on to the Bot that keeps it, and is not kept here a second time. */
    passed?: readonly string[]
  },
  now: Date
): MemoryFix {
  const known = botMemoryFactKeys(turn.before)
  const lines = file.split(/\r?\n/)
  const facts = parseBotMemoryFacts(file)
  const keyOf = (index: number): string => botMemoryLineKey({ line: lines[index] ?? '', after: null }) ?? ''
  let fresh = facts.filter((fact) => !known.has(keyOf(fact.line)))
  const secret = new Set(fresh.filter((fact) => looksSecret(fact.text)).map((fact) => fact.line))
  const passedOn = turn.passed ?? []
  const twice = new Set(
    fresh.filter((fact) => !secret.has(fact.line) && passedOn.some((words) => sharedPart(fact.text, words) >= 0.5)).map((fact) => fact.line)
  )
  // Another Bot's line copied here would later pass for a newer word than its own, so no other Bot is shown
  // it. The line stays: a Bot that finds its own writing gone goes looking for why.
  const copied = new Set(
    fresh
      .filter(
        (fact) =>
          sharedPart(fact.text, turn.said) < 0.3 &&
          (turn.others ?? []).some((line) => sharedPart(line, fact.text) >= 0.6)
      )
      .map((fact) => fact.text)
  )
  fresh = fresh.filter((fact) => !secret.has(fact.line) && !twice.has(fact.line) && !copied.has(fact.text))
  const alone = saidAlone(turn.said)
  const added = fresh.map((fact) => fact.text)
  // "这个别告诉别人" is about what was written the turn before.
  const earlier = fresh.length === 0 && aloneOnly(turn.said) ? turn.last : []
  let text = lines.filter((_line, index) => !secret.has(index) && !twice.has(index)).join(file.includes('\r\n') ? '\r\n' : '\n')
  let failed: string | null = null
  const wrote = file !== turn.before || turn.topicsChanged
  const stated = facts.some((fact) => !secret.has(fact.line) && sharedPart(fact.text, turn.said) >= 0.5 && wordsOf(fact.text).size > 1)
  const passed = passedOnly(turn.said, turn.reply)
  // An older line on the same thing is just what is being changed; one with the new number is not.
  const number = /\d[\d,.]*/.exec(turn.said)?.[0]
  const hasNumber = number !== undefined && facts.some((fact) => fact.text.includes(number) && sharedPart(fact.text, turn.said) >= 0.3)
  if (!claimsNoted(turn.reply) && passed && !wrote && !hasNumber && !looksSecret(turn.said)) {
    const fact = changedFact(turn.said, turn.reply, now)
    text = addFactFrom(text, fact, dayText(now), alone ? ALONE_LABEL : null)
    added.push(fact)
  } else if (passedOn.length === 0 && claimsNoted(turn.reply) && (!wrote || (secret.size > 0 && fresh.length === 0)) && !stated && earlier.length === 0) {
    if (looksSecret(turn.said) || secret.size > 0) {
      failed = '消息含密码或密钥，未保存到记忆。'
    } else if (wordsOf(turn.said).size < 2) {
      failed = '记忆保存失败，请重新发送。'
    } else {
      const fact = passed ? changedFact(turn.said, turn.reply, now) : factFrom(turn.said, now)
      text = addFactFrom(text, fact, dayText(now), alone ? ALONE_LABEL : null)
      added.push(fact)
    }
  }
  return { text, added: added.length === 0 ? [...earlier] : added, copied: [...copied], secrets: secret.size, failed }
}

const sinceOwner = (rows: Pick<TurnEndedRows, 'items'>): TurnEndedRows['items'] =>
  rows.items.slice(rows.items.findLastIndex(({ body }) => body.kind === 'message' && body.role === 'user') + 1)

/** Antigravity stops without a word once it is told no. */
export const toldNo = (rows: Pick<TurnEndedRows, 'items'>): boolean =>
  sinceOwner(rows).some(
    ({ body }) =>
      body.kind === 'approval' &&
      body.resolution.state === 'resolved' &&
      body.options.find((option) => option.id === body.resolution.selectedOptionId)
        ?.intent === 'reject_once'
  )

const wordsIn = (rows: TurnEndedRows): string =>
  sinceOwner(rows)
    .flatMap(({ body }) =>
      body.kind === 'message' && body.role === 'assistant'
        ? body.blocks.flatMap((block) => (block.type === 'text' ? [block.text] : []))
        : []
    )
    .join('\n')

/** Runs after Orca's own turn end, on the same queue of that Bot's memory changes. */
export async function settleMemory(
  runtime: OrcaRuntimeService,
  sessionId: string,
  rows: Promise<TurnEndedRows>
): Promise<void> {
  const turn = heard.get(sessionId)
  const bot = runtime.bots.list().find((entry) => entry.id === turn?.botId)
  if (!turn || !bot || turn.ended) {
    return
  }
  // Kept until the next one: Orca's own turn end, still queued, asks whether it was for this Bot alone.
  turn.ended = true
  const passed = [...(turnOf(sessionId)?.passed ?? [])]
  const say = (text: string): void => writeInChat(sessionId, { kind: 'status', text }, NOTE_LINE)
  const folder = botHomeFolder(bot)
  const ended = await rows
  const reply = wordsIn(ended)
  if (!reply.trim() && toldNo(ended)) {
    say('操作未执行。如需更改方式，请重新说明。')
  }
  if ((await firstBots([bot])).helper) {
    await noteOffer(reply)
  }
  const topics = await topicsOf(folder)
  const changed = [...topics].filter(([name, text]) => turn.topics.get(name) !== text)
  let secrets = 0
  for (const [name, text] of changed) {
    const kept = text.split('\n').filter((line) => !looksSecret(line))
    secrets += text.split('\n').length - kept.length
    if (kept.length < text.split('\n').length) {
      await writeFile(join(folder, 'memory', name), kept.join('\n'))
    }
  }
  // A Bot's rules change only by the owner's nod or in the owner's form (luma-soul.ts); anything else a turn wrote there goes back.
  const soul = await read(join(folder, 'SOUL.md'))
  const { facts } = personalIn(turn.soul, soul)
  if (soul !== turn.soul && turn.soul) {
    await writeFile(join(folder, 'SOUL.md'), turn.soul)
  }
  const made: { fix: MemoryFix | null } = { fix: null }
  try {
    await runtime.bots.memory.change(bot.id, folder, { kind: 'bot', sessionId }, (file) => {
      made.fix = putRight(
        file,
        {
          said: turn.text,
          reply,
          before: turn.memory,
          // What was kept count of stands in its own record, not here too.
          topicsChanged: changed.length > 0 || turn.soulSaved === true || talliedFrom(sessionId, turn.text),
          last: lastWritten.get(sessionId) ?? [],
          others: othersLines(sessionId),
          passed
        },
        new Date()
      )
      const personal = facts.filter((fact) => !looksSecret(fact))
      made.fix.added.push(...personal)
      made.fix.text = personal.reduce(
        (text, fact) => addFactFrom(text, fact, dayText(new Date()), saidAlone(turn.text) ? ALONE_LABEL : null),
        made.fix.text
      )
      return botMemoryChange(file, made.fix.text)
    })
  } catch (error) {
    console.warn('[luma] memory not put right', error)
    if (claimsNoted(reply)) {
      say('记忆保存失败，请稍后重试。')
    }
    return
  }
  const { fix } = made
  if (!fix) {
    return
  }
  lastWritten.set(sessionId, fix.added)
  if (fix.copied.length > 0) {
    await keepCopies(bot.id, fix.copied, Date.now())
  }
  if (saidAlone(turn.text)) {
    const topicLines = changed.flatMap(([name, text]) => {
      const before = new Set((turn.topics.get(name) ?? '').split('\n'))
      return text.split('\n').filter((line) => line.trim() && !line.startsWith('#') && !before.has(line))
    })
    await keepAlone(bot.id, [...fix.added, ...topicLines, ...(aloneOnly(turn.text) ? [] : [turn.text])], Date.now())
  }
  if (fix.failed) {
    say(fix.failed)
  } else if (fix.secrets + secrets > 0) {
    say('内容含密码或密钥，未保存到记忆。')
  }
}
