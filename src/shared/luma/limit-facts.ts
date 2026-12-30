// Two facts about running out that the chat records' own reader needs too, so nothing else comes with them.

/** Money run out does not come back by the clock; only the owner can add to it. */
export const OUT_OF_MONEY = /insufficient[\s_-]*balance|\b402\b|余额不足|balance is (?:too low|insufficient)/i
/** Gone on after the time the account named, and out again within this: the time was wrong, so no more by itself. */
const SOON_MS = 30 * 60_000
export const endedSoon = (turn: { startedAt?: number; requestedAt?: number; completedAt?: number }): boolean =>
  turn.completedAt !== undefined && turn.completedAt - (turn.startedAt ?? turn.requestedAt ?? turn.completedAt) < SOON_MS
