// 只在新装以后第一次打开时放一次，后面跟着起名、选 AI 那几页。老用户升级上来，放 Bot 的文件夹早就在了，两样都没有。
// 动画放过、那几页没走完就关了的：下次不再放动画，只接着走那几页。
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { FirstRun } from '../../../shared/luma/opening'

const FILE = 'luma-opening.json'
type Noted = 'due' | 'pages' | 'done'

const read = (folder: string): Noted | null => {
  try {
    const { state } = JSON.parse(readFileSync(join(folder, FILE), 'utf8')) as { state?: unknown }
    return state === 'due' || state === 'pages' ? state : 'done'
  } catch {
    // A note that is there and can not be read must not play it again and again.
    return existsSync(join(folder, FILE)) ? 'done' : null
  }
}
const write = (folder: string, state: Noted): boolean => {
  try {
    writeFileSync(join(folder, FILE), JSON.stringify({ state }))
    return true
  } catch {
    return false
  }
}

let state: Noted = 'done'
/** Asked for with LUMA_FIRST_RUN=again where it is long done: nothing is noted, and nothing on the pages is saved. */
let rehearsal = false

/** Asked once at every start, before anything else is made in `folder`. */
export function noteOpeningAtStart(folder: string): boolean {
  const noted = read(folder)
  if (noted === null) {
    const fresh = !existsSync(join(folder, 'bots'))
    // Noted before it plays: a start that breaks off before the animation still gets it next time.
    state = write(folder, fresh ? 'due' : 'done') && fresh ? 'due' : 'done'
  } else {
    state = noted
  }
  rehearsal = state === 'done' && process.env.LUMA_FIRST_RUN === 'again'
  if (rehearsal) {
    state = 'due'
  }
  return state === 'due'
}
function note(folder: string): void {
  if (!rehearsal) {
    write(folder, state)
  }
}
export const isOpeningDue = (): boolean => state === 'due'

/** The owner's own copy has none; a rehearsal must not touch the Bots that are there. */
export const firstRun = (): FirstRun =>
  state === 'done' ? 'no' : rehearsal ? 'rehearsal' : process.env.LUMA_MODE === 'public' ? 'yes' : 'no'

/** From here on it is never shown by itself again, whatever comes of this one. */
export function noteOpeningPlayed(folder: string): void {
  if (state === 'due') {
    state = 'pages'
    note(folder)
  }
}
/** The pages after it are done with, or skipped. */
export function noteFirstRunDone(folder: string): void {
  state = 'done'
  note(folder)
}
