// What Luma puts beside a chat's next message, always after everything already sent: who else there is, what
// the other Bots remember of these words, and news of jobs.
import type { AgentJournalMessageItem } from '../../shared/agent-session/journal/agent-session-journal-types'
import { asksOfIt } from '../../shared/luma/bot-mail'
import { LUMA_CONTINUE_MESSAGE } from '../../shared/luma/limit-waits'
import type { TurnEndedRows, TurnEndedVerdict } from '../native-chat/agent-session-wire/structured-agent-session-turn-context'
import type { BotTurnNote, BotTurnNoteRead } from '../bots/bot-active-work'
import { botOfSession } from '../bots/bot-session-tabs'
import { logTurn } from './luma-diagnostics'
import { firstBots } from './luma-first-bots'
import { forgetYeses, noteGiven } from './luma-given'
import { lumaRuntime } from './luma-runtime'
import { besideBook, forgetBook } from './luma-book'
import { hearWrong, noteSkillFiles, setAsideSkillFiles, settleSkill } from './luma-learn'
import { untoldNews } from './luma-jobs'
import { noteTurnOpener } from './luma-mail'
import { besideWords, forgetShown } from './luma-recall'
import { hearOwner, settleMemory } from './luma-remember'
import { forgetPageNote, pageNote, settlePage } from './luma-boards'
import { isOwnerMessage } from './luma-journal'
import { settleAgyCalls } from '../../../luma/guard/agy-check.mjs'
import { lumaFolder } from './luma-store'
import { trustPrograms } from './luma-programs'
import { besideOwnDuty } from './luma-own-duty'
import { besideRepeats } from './luma-repeats'
import { forgetWorkYes, ownerSpoke } from './luma-work-yes'
import { botDuty, forgetTold, wherePart, whoAndWhen } from './luma-roster'
import { placeTurnBegins, placeWords } from './luma-workspace'

type Message = Partial<
  Pick<AgentJournalMessageItem, 'typedBy' | 'automationRun' | 'from' | 'command' | 'blocks' | 'origin'>
>

/** Mail another Bot sent, a question or an answer. */
const isBots = (message: Message | undefined): boolean =>
  message?.from?.kind === 'agent' && message.from.senders.some((sender) => sender.bot === true)

export async function lumaTurnNote(
  sessionId: string,
  botId: string,
  message: Message | undefined
): Promise<BotTurnNote | null> {
  const runtime = lumaRuntime()
  const bots = runtime?.bots.list() ?? []
  const bot = bots.find((entry) => entry.id === botId)
  if (!runtime || !bot) {
    return null
  }
  const owners = isOwnerMessage(message)
  const text = (message?.blocks ?? []).map((block) => (block.type === 'text' ? block.text : '')).join('\n')
  const said = owners ? text : ''
  noteTurnOpener(sessionId, owners ? 'owner' : !isBots(message) ? 'other' : asksOfIt(text) ? 'bot' : 'answer', said)
  placeTurnBegins(sessionId)
  const where = await wherePart(await placeWords(runtime, bot), sessionId)
  if (!owners) {
    // Begun by the clock, or gone on with after a limit: what the owner nodded to before was for then.
    if (
      message?.automationRun ||
      message?.blocks?.some((block) => block.type === 'text' && block.text === LUMA_CONTINUE_MESSAGE)
    ) {
      forgetYeses(sessionId)
      forgetWorkYes(sessionId)
    }
    // A colleague's question, a set time, or a limit continuation finds the same workspace and the same limits.
    return where
  }
  const attached = (message?.blocks ?? []).flatMap((block) =>
    'path' in block && typeof block.path === 'string' ? [block.path] : []
  )
  const { helper, maker } = await firstBots(bots)
  // 运维 has no duty left that could be added to.
  const repeated = async (): Promise<{ text: string; given: () => void } | null> =>
    helper === botId ? besideRepeats(said, sessionId) : maker === botId ? null : besideOwnDuty(said, sessionId, { id: bot.id, name: bot.name, duty: await botDuty(bot) })
  const [who, beside, news, repeats] = await Promise.all([
    whoAndWhen(bots, { sessionId, botId }),
    besideWords(runtime, { sessionId, botId }, said),
    untoldNews(sessionId),
    repeated(),
    hearOwner(sessionId, bot, said),
    noteGiven({ sessionId, botId }, said, attached),
    ownerSpoke(sessionId)
  ])
  const page = await pageNote(sessionId, botId).catch(() => null)
  const parts = [who, where, page, news && { text: news.text, given: news.told }, beside, repeats].filter((part) => part !== null)
  return parts.length === 0
    ? null
    : {
        text: parts.map((part) => part.text).join('\n\n'),
        given: () => parts.forEach((part) => part.given())
      }
}

/** In place of Orca's own note, which reminds a Bot of Items nobody sees here. `background`: runs Orca opens
 *  by itself, never the owner. */
export function withLumaTurnNote(background: (sessionId: string) => boolean): BotTurnNoteRead {
  return async (sessionId, botId, message) => {
    if (background(sessionId)) {
      return null
    }
    const usual = lumaTurnNote(sessionId, botId, message).catch((error: unknown) => {
      console.warn('[luma] turn note failed', error)
      return null
    })
    const [note, book] = await Promise.all([usual, bookNote(sessionId, botId, message)])
    return note && book
      ? { text: `${note.text}\n\n${book.text}`, given: () => [note, book].forEach((part) => part.given()) }
      : (note ?? book)
  }
}

/** The owner's rules and the Bot's own skills, whoever opened the turn: at a set time and for a colleague they hold too. */
async function bookNote(sessionId: string, botId: string, message: Message | undefined): Promise<BotTurnNote | null> {
  try {
    const bot = lumaRuntime()?.bots.list().find((entry) => entry.id === botId)
    if (!bot) {
      return null
    }
    if (isOwnerMessage(message)) {
      await hearWrong(sessionId, (message?.blocks ?? []).map((block) => (block.type === 'text' ? block.text : '')).join('\n'))
    }
    await noteSkillFiles(sessionId, bot)
    return await besideBook(sessionId, botId)
  } catch (error) {
    console.warn('[luma] rules and skills not told', error)
    return null
  }
}

/** After Orca's own turn end: the Bot's memory made to match what it told the owner. */
export function lumaTurnEnded(sessionId: string, readItems: (since: number | null) => Promise<TurnEndedRows>, ended?: Partial<TurnEndedVerdict>): void {
  const runtime = lumaRuntime()
  if (runtime) {
    void trustPrograms()
    settleAgyCalls({ folder: lumaFolder(), sessionId })
    void settleMemory(runtime, sessionId, readItems(null)).catch((error: unknown) =>
      console.warn('[luma] turn end not settled', error)
    )
    void settleSkill(sessionId, readItems(null), ended).catch((error: unknown) => console.warn('[luma] a skill was not settled', error))
    const bot = botOfSession(runtime.bots, sessionId)
    void readItems(null).then(({ items }) => logTurn(items, bot ?? null, ended?.outcome)).catch(() => {})
    if (bot) {
      if(ended && typeof ended==='object' && 'outcome' in ended && ended.outcome==='success'){
        void settlePage(bot.id,sessionId,readItems(null)).catch(()=>console.warn('[luma] page update refused'))
      }
      void setAsideSkillFiles(sessionId, bot).catch((error: unknown) => console.warn('[luma] skill files not looked at', error))
    }
  }
}

/** A conversation that lost its history is told everything again. */
export function forgetLumaNotes(sessionId: string): void {
  forgetShown(sessionId)
  forgetTold(sessionId)
  forgetBook(sessionId)
  forgetPageNote(sessionId)
}
