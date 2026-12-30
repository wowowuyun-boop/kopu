/** Chats whose newest question to another Bot has no answer, by session: whom they asked, and what the owner was told. */
export const asking = new Map<string, { who: string; said: string | null; at: number }>()

/** The left column's line for a chat that has said nothing itself since it asked. */
export function askedLine(sessionId: string): { said: string; at: number } | null {
  const now = asking.get(sessionId)
  return now ? { said: now.said ?? `正在询问${now.who}`, at: now.at } : null
}
