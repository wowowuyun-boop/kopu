// The one way a Bot's SOUL.md changes in Luma: the owner's own form, or, once the owner has nodded, 全能王 and for its own
// duty the Bot itself. Anything else a turn leaves in it is put back at the turn's end (luma-remember.ts).
import { existsSync, readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isStarterSoul } from '../../shared/bot-soul'
import type { Bot } from '../../shared/bot-types'
import { dutyOf, introOf, withDuty, withIntro } from '../../shared/luma/bot-duty'
import { withoutOldLines } from '../../shared/luma/first-bots'
import { botHomeFolder } from '../bots/bot-home'
import { durableWriteTempPath, writeFileDurable } from '../filesystem/durable-file-write'
import { hashOf, saveCopy } from '../../../luma/guard/guard-core.mjs'
import { LumaError, lumaFolder } from './luma-store'
import { savedRows } from './luma-undo'

const listeners = new Set<(botId: string, soul: string) => void>()
/** Hears each change made here, so a turn running meanwhile does not take it for the Bot's own. */
export const onSoulSaved = (listener: (botId: string, soul: string) => void): void => void listeners.add(listener)

export const readSoul = (bot: Pick<Bot, 'folder'>): Promise<string> =>
  readFile(join(botHomeFolder(bot), 'SOUL.md'), 'utf8')

export async function saveSoul(bot: Pick<Bot, 'id' | 'folder'>, soul: string): Promise<void> {
  listeners.forEach((listener) => listener(bot.id, soul))
  const path = join(botHomeFolder(bot), 'SOUL.md')
  // A new Bot's starter text is nothing to go back to.
  if (existsSync(path) && !isStarterSoul(readFileSync(path, 'utf8'))) {
    saveCopy(join(lumaFolder(), 'undo'), path, 'edit')
  }
  await writeFileDurable(durableWriteTempPath(path), path, soul)
}

/** A new name goes over the old one at the top of SOUL.md, where a Bot reads who it is. A heading the owner worded
 *  otherwise stays theirs. No copy is kept: going back to earlier rules is not going back to an earlier name. */
export async function renameInSoul(bot: Pick<Bot, 'id' | 'folder'>, before: string, after: string): Promise<void> {
  const soul = await readSoul(bot).catch(() => '')
  const [first = '', ...rest] = soul.split('\n')
  if (before === after || first.trimEnd() !== `# ${before}`) {
    return
  }
  const next = [`# ${after}${first.endsWith('\r') ? '\r' : ''}`, ...rest].join('\n')
  listeners.forEach((listener) => listener(bot.id, next))
  const path = join(botHomeFolder(bot), 'SOUL.md')
  await writeFileDurable(durableWriteTempPath(path), path, next)
}

/** The newest kept SOUL.md that `differs`, without the lines that no longer hold: those going was no change of the owner's. */
async function keptSoul(bot: Pick<Bot, 'folder'>, differs: (kept: string) => boolean): Promise<string | null> {
  const path = join(botHomeFolder(bot), 'SOUL.md')
  const now = hashOf(path)
  for (const { blob } of (await savedRows()).filter((entry) => entry.path === path && entry.blob !== now).toReversed()) {
    const kept = blob ? await readFile(join(lumaFolder(), 'undo', 'blobs', blob), 'utf8').catch(() => null) : null
    const soul = kept === null ? null : withoutOldLines(kept)
    if (soul !== null && differs(soul)) {
      return soul
    }
  }
  return null
}

/** Back to the rules before the last change; done again, forward once more. */
export async function undoSoul(bot: Pick<Bot, 'id' | 'folder' | 'name'>): Promise<string> {
  const now = await readSoul(bot)
  const soul = await keptSoul(bot, (kept) => kept !== now)
  if (soul === null) {
    throw new LumaError('nothing_to_restore', `「${bot.name}」的规矩没有改动前的留底。`)
  }
  await saveSoul(bot, soul)
  return soul
}

/** Its duty alone as it was before it last changed; everything else in SOUL.md stays as it is now. */
export async function undoDuty(bot: Pick<Bot, 'id' | 'folder' | 'name'>): Promise<string> {
  const now = await readSoul(bot)
  const kept = await keptSoul(bot, (soul) => dutyOf(soul) !== null && dutyOf(soul) !== dutyOf(now))
  if (kept === null) {
    throw new LumaError('nothing_to_restore', '你的分工没有改过，没有可以改回去的。')
  }
  const soul = withDuty(now, bot.name, dutyOf(kept)!)
  await saveSoul(bot, soul)
  return soul
}

/** `open`: the Bot that takes anything. Its new words stay a description; as a duty they would hold it to them. */
export async function setDuty(bot: Bot, duty: string, open = false): Promise<void> {
  const soul = await readSoul(bot)
  await saveSoul(bot, open && !dutyOf(soul) && introOf(soul) ? withIntro(soul, duty) : withDuty(soul, bot.name, duty))
}
