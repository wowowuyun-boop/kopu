// Mail between Bots, as the owner should see it: at most one grey line, never the letter itself.
import type { AgentMessageSource } from '../agent-session/journal/agent-session-message-source'

/** How a letter begins that passes on what the owner wants, not a question of the Bot's own. */
export const TOLD = '主人交代：'

export type BotMail = {
  /** `question` and `handoff` are another Bot's business; an `answer` comes back to a question this Bot asked
   *  for the owner, so what it says next is for them. */
  kind: 'question' | 'handoff' | 'answer'
  who: string
  /** The letter's own words. */
  said: string
}

// A chat's saved last turn keeps the letter as one line, so what follows the banner may be on it.
const BANNER = /^──── From: .*? \((\w+)\) ────/m
export const isMailText = (text: string): boolean => text.startsWith('──── From: ')

export const mailKind = (text: string): BotMail['kind'] => {
  const kind = BANNER.exec(text)?.[1]
  return kind === 'question' || kind === 'handoff' ? kind : 'answer'
}

/** Whether letters ask something of the Bot they reach, not only answer it. */
export const asksOfIt = (text: string): boolean =>
  [...text.matchAll(new RegExp(BANNER, 'gm'))].some(([banner]) => mailKind(banner) !== 'answer')

/** Null for anything another Bot did not write. */
export function readBotMail(from: AgentMessageSource | undefined, text: string): BotMail | null {
  if (from?.kind !== 'agent' || from.orchestration?.message !== 'mail-notice') {
    return null
  }
  const sender = from.senders.find((entry) => entry.bot) ?? from.senders[0]
  const said = from.orchestration.messages.flatMap(({ content }) => {
    const range = content?.body ?? content?.subject
    return range ? [text.slice(range[0], range[1]).trim()] : []
  })
  const banners = [...text.matchAll(new RegExp(BANNER, 'gm'))].map(([banner]) => mailKind(banner))
  // Several letters at once: one answer among them is enough for the owner to be waiting on what comes.
  const kind = banners.includes('answer') ? 'answer' : (banners[0] ?? 'answer')
  return { kind, who: sender?.name ?? '别的 Bot', said: said.join('\n\n') }
}

const SENDS = /\borca(?:\.cmd|\.exe)?\s+(?:orchestration\s+(?:reply|send|ask)|luma\s+(?:ask|start|add|deliver))\b/
const FROM_FILE = /--(?:body|question|note|task|text|brief|summary)-file[\s=]+(?:'([^']+)'|"([^"]+)"|(\S+))/g
const BODY = /--body[\s=]+(?:'((?:[^']|'')*)'|"((?:[^"`]|`.|"")*)")/

const commandOf = (input: unknown): string => {
  const command: unknown = typeof input === 'object' && input !== null
    ? (Reflect.get(input, 'command') ?? Reflect.get(input, 'CommandLine') ?? Reflect.get(input, 'cmd'))
    : input
  return Array.isArray(command) ? command.join(' ') : typeof command === 'string' ? command : ''
}

/** Files a command only read a letter from: drafts, never work made for the owner. */
export function letterDrafts(input: unknown): string[] {
  const command = commandOf(input)
  if (!SENDS.test(command)) {
    return []
  }
  const kept = new Map([...command.matchAll(/\$(\w+)\s*=\s*(?:'([^'\n]+)'|"([^"\n]+)")/g)].map(([, name, single, double]) => [name!.toLowerCase(), (single ?? double)!]))
  return [...command.matchAll(FROM_FILE)].map((match) => {
    const named = (match[1] ?? match[2] ?? match[3])!
    return (/^\$\w+$/.test(named) ? kept.get(named.slice(1).toLowerCase()) : undefined) ?? named
  })
}

const ASKS = /\borca(?:\.cmd|\.exe)?\s+luma\s+ask\s+(?:--bot[\s=]+)?(?:'((?:[^']|'')+)'|"([^"]+)"|(\S+))/
/** The Bot a command puts a question to, by the name in it. */
export function asksWhom(input: unknown): string | null {
  const [, single, double, bare] = ASKS.exec(commandOf(input)) ?? []
  return (single ?? double ?? bare)?.replace(/^bot:/i, '') ?? null
}

/** What a command answered another Bot with, when it is written in the command itself. */
export function answeredWith(input: unknown): string | null {
  const command = commandOf(input)
  if (!/\borchestration\s+reply\b/.test(command)) {
    return null
  }
  const [, single, double] = BODY.exec(command) ?? []
  return single?.replaceAll("''", "'") ?? double?.replace(/`(.)/g, '$1') ?? null
}
