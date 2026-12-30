// The owner's one yes to ordinary work. It covers what they asked for: this chat until they say something new, and
// the helpers it sent out, for as long as those are at it. Deleting, publishing, paying, looking elsewhere and
// changes to Windows are never part of it.
import { jobsStore } from './luma-jobs'

const LONGEST_MS = 3 * 60 * 60_000
const said = new Map<string, number>()

/** The chat the owner knows: a helper's is the one that sent it. */
async function chatOf(sessionId: string, sentBy: (sessionId: string) => Promise<string | null>): Promise<string> {
  return (await sentBy(sessionId)) ?? sessionId
}

export async function noteWorkYes(sessionId: string, sentBy: (sessionId: string) => Promise<string | null>): Promise<void> {
  said.set(await chatOf(sessionId, sentBy), Date.now())
}

export async function hasWorkYes(sessionId: string, sentBy: (sessionId: string) => Promise<string | null>): Promise<boolean> {
  const at = said.get(await chatOf(sessionId, sentBy))
  return at !== undefined && Date.now() - at < LONGEST_MS
}

/** The owner said something new: a new thing to ask about, unless helpers are still at the last one. */
export async function ownerSpoke(sessionId: string): Promise<void> {
  if (!said.has(sessionId)) {
    return
  }
  const { jobs } = await jobsStore().read()
  const going = jobs.some((job) => job.sessionId === sessionId && !job.delivered && !job.stopAt && !job.startError && !job.stalled)
  if (!going) {
    said.delete(sessionId)
  }
}

/** The work goes on without the owner there: whatever comes now is asked about anew. */
export const forgetWorkYes = (sessionId: string): void => void said.delete(sessionId)
