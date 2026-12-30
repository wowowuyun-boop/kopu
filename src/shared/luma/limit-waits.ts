// When an account ran out and nobody said when it is back: how long Lumako waits before each careful try, and what it
// says to the Bot when it goes on. Everything else about going on by itself is Orca's own.
const MINUTE = 60_000

/** One wait per try in a row; past the last one Orca's own cap of five leaves it to the owner. */
export const GUESS_WAITS_MS: readonly number[] = [15, 30, 60, 120, 240].map((minutes) => minutes * MINUTE)

export const LUMA_CONTINUE_MESSAGE =
  '额度恢复了，接着做刚才停下的那件事。先看清已经做到哪一步：做完的不要重做，发过、删过、写过的不要再来一遍，只做剩下的。停下之前主人点过的头都不算数了，要删除、发到外面、花钱的，照样重新问。做完照常说结果，不用解释额度的事。'

type Cut = { window?: string; turnItemId: string; resetsAt?: number; turnEndedAt?: number; chain?: number }

/** The next careful try for a stop with no known end; what is known stays as it is. */
export function withGuessedReset<T extends Cut>(cut: T): T & { resetsAt?: number; resetFromSwitch?: true; guessed?: true } {
  // Money run out does not come back by waiting.
  const wait = cut.resetsAt === undefined && cut.window !== 'credits' ? GUESS_WAITS_MS[cut.chain ?? 0] : undefined
  return wait === undefined || cut.turnEndedAt === undefined
    ? cut
    : { ...cut, resetsAt: cut.turnEndedAt + wait, resetFromSwitch: true, guessed: true }
}
