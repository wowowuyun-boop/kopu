// The owner's sentence that one Bot passed straight on to another by `orca luma ask`: taken here as Lumako heard it, the
// moment the question goes out, so the Bot that gets it is checked against the owner's words and not against the retelling.
// It counts in the one chat the question reached, until that is answered. Kept in memory alone: after a restart nobody can
// say whose words they were.
import { parseOrcaSessionAddress } from '../../shared/agent-session/identity/orca-session-address'
import { lettersOf } from './luma-exchanges'

type Words = { said: string; at: number }
type Passed = Words & { sessionId: string; askedAt: number }
/** By the Bot asked: the newest question to it from each chat. */
const passed = new Map<string, Map<string, Passed>>()
/** A letter's moment may be known to the second only. */
const SECOND = 1_000
const CHATS_KEPT = 100

/** As a question goes out. `words`: what the owner said to the Bot that asks, when it is that it passes on (luma-mail.ts);
 *  anything else, the clock's or a third Bot's, passes nothing on and ends what that chat passed before. */
export function notePassed(sessionId: string, botId: string, words: Words | null, now = Date.now()): void {
  const chats = passed.get(botId) ?? new Map<string, Passed>()
  passed.set(botId, chats)
  chats.delete(sessionId)
  if (words) {
    chats.set(sessionId, { sessionId, ...words, askedAt: now })
    if (chats.size > CHATS_KEPT) {
      chats.delete(chats.keys().next().value ?? '')
    }
  }
}

/** What the owner said, in which chat and when, where `sessionId` is the chat such a question reached and has yet to
 *  answer: the newest first, as several Bots may pass something on at once. Empty for every other mail. */
export function passedTo(sessionId: string, botId: string, letters = lettersOf): (Words & { sessionId: string })[] {
  return [...(passed.get(botId)?.values() ?? [])]
    .filter((one) => {
      // Only the letter that went out with it: a later one from the same chat may not be the owner's.
      const letter = letters(one.sessionId).find(({ to, at }) => at >= one.askedAt - SECOND && parseOrcaSessionAddress(to) === sessionId)
      return letter !== undefined && letter.answer === null && letter.noticedAt === null
    })
    .toSorted((a, b) => b.askedAt - a.askedAt)
    .map(({ said, at, sessionId: from }) => ({ said, at, sessionId: from }))
}
