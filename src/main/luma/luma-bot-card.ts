// What the owner's page about one Bot shows of its own files: what it is really for, and what it remembers.
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parseBotMemoryFacts } from '../../shared/bot-memory-lines'
import type { Bot } from '../../shared/bot-types'
import { purposeOf } from '../../shared/luma/bot-duty'
import type { LumaBotCard } from '../../shared/luma/views'
import { botHomeFolder } from '../bots/bot-home'
import { ALONE_LABEL, saidAloneTo, tellsAny } from './luma-private'

const read = (path: string): Promise<string> => readFile(path, 'utf8').catch(() => '')

export async function botCard(bot: Pick<Bot, 'id' | 'folder'>): Promise<LumaBotCard> {
  const folder = botHomeFolder(bot)
  const [soul, memory, names, alone] = await Promise.all([
    // Unlike the memory, an unreadable SOUL.md is said: a form that took it for empty would write over it.
    readFile(join(folder, 'SOUL.md'), 'utf8'),
    read(join(folder, 'MEMORY.md')),
    readdir(join(folder, 'memory')).catch(() => []),
    saidAloneTo(bot.id)
  ])
  const lines = memory.split(/\r?\n/)
  const notes = await Promise.all(
    names.filter((name) => name.endsWith('.md')).map(async (name) => ({ name: name.slice(0, -3), text: (await read(join(folder, 'memory', name))).trim() }))
  )
  return {
    purpose: purposeOf(soul) ?? '',
    facts: parseBotMemoryFacts(memory).map(({ line, date, text, source }) => ({
      line: lines[line] ?? text,
      date,
      text,
      alone: source === ALONE_LABEL || tellsAny(text, alone)
    })),
    notes: notes.filter(({ text }) => text)
  }
}
