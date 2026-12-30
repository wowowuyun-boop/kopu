// The old shared notebook, moved once into the Bots' own memories. The notebook file itself is never changed,
// so an earlier Luma opened on this data still finds it.
import { copyFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { botMemoryChange, parseBotMemoryFacts } from '../../shared/bot-memory-lines'
import type { Bot } from '../../shared/bot-types'
import { isDefinitiveAbsence } from '../../shared/errors/definitive-filesystem-absence'
import { botHomeFolder } from '../bots/bot-home'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { mainBotOf } from './luma-about'
import { addFactFrom, ALONE_LABEL, keepAlone } from './luma-private'
import { createLumaStore, lumaFolder } from './luma-store'
import { dayText } from './luma-words'

export const NOTEBOOK_LABEL = '小本子'
type OldLine = {
  id: string
  text: string
  at: number
  path?: string
  onlyBotId?: string | null
  source?: { botId?: string | null }
}
type MovedState = { moved: { key: string; botId: string; at: number }[] }

/** Whose memory a line goes to: the one it was for, else whoever wrote it, else the main Bot. */
export function homeOfLine(line: OldLine, bots: readonly Pick<Bot, 'id' | 'createdAt'>[]): string | null {
  const known = (id: string | null | undefined): id is string => bots.some((bot) => bot.id === id)
  return known(line.onlyBotId) ? line.onlyBotId : known(line.source?.botId) ? line.source.botId : mainBotOf(bots)
}

export async function moveNotebook(
  runtime: Pick<OrcaRuntimeService, 'bots'>,
  folder = lumaFolder()
): Promise<{ moved: number; left: number }> {
  let old: { lines?: OldLine[] }
  try {
    old = JSON.parse(await readFile(join(folder, 'notebook.json'), 'utf8')) as { lines?: OldLine[] }
  } catch (error) {
    if (isDefinitiveAbsence(error)) {
      return { moved: 0, left: 0 }
    }
    throw error
  }
  // Beside the memories themselves, so putting back an older backup of those also moves the lines again.
  const store = createLumaStore<MovedState>('.luma-notebook-moved', () => ({ moved: [] }), () => join(folder, '..', 'bots'))
  const done = new Set((await store.read()).moved.map((entry) => entry.key))
  const keyOf = (line: OldLine): string => `${line.id}\n${line.text}`
  const waiting = (old.lines ?? []).filter((line) => line.text?.trim() && !done.has(keyOf(line)))
  const bots = runtime.bots.list()
  if (waiting.length === 0 || bots.length === 0) {
    return { moved: 0, left: waiting.length }
  }
  await copyFile(join(folder, 'notebook.json'), join(folder, `notebook-搬家前-${dayText(new Date())}-${Date.now()}.json`))
  let moved = 0
  // Oldest first, so the newest line ends up on top, as MEMORY.md keeps them.
  for (const line of waiting.toSorted((a, b) => a.at - b.at)) {
    const bot = bots.find((entry) => entry.id === homeOfLine(line, bots))!
    const text = (line.path && !line.text.includes(line.path) ? `${line.text}（${line.path}）` : line.text).replace(/\s+/g, ' ').trim()
    const alone = Boolean(line.onlyBotId)
    await runtime.bots.memory.change(bot.id, botHomeFolder(bot), { kind: 'owner' }, (file) =>
      parseBotMemoryFacts(file).some((entry) => entry.text === text)
        ? { added: [], removed: [] }
        : botMemoryChange(
            file,
            addFactFrom(file, text, dayText(new Date(line.at)), alone ? ALONE_LABEL : NOTEBOOK_LABEL)
          )
    )
    if (alone) {
      await keepAlone(bot.id, [text], line.at)
    }
    // Noted only once written, line by line: a stop in the middle goes on from here.
    await store.update((state) => {
      state.moved.push({ key: keyOf(line), botId: bot.id, at: Date.now() })
    })
    moved += 1
  }
  return { moved, left: 0 }
}
