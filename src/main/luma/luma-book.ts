// Each Bot's own skills and the owner's rules for it, in Lumako's data and nowhere else: a Bot can not write there
// (guard-core.mjs, OWN_DATA), and only the owner's window may change them (rpc/methods/luma-book.ts). What holds now is
// put beside the chat's next message whenever it changed, so a rule counts from the owner's next sentence on and a
// skill that is off is not told at all.
import { createHash, randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Bot } from '../../shared/bot-types'
import { RULES_MOST, SKILLS_MOST, takeRules, type LumaBookChange, type LumaRule, type LumaSkill } from '../../shared/luma/book'
import { botHomeFolder } from '../bots/bot-home'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { firstBots } from './luma-first-bots'
import { looksSecret } from './luma-secrets'
import { saveSoul } from './luma-soul'
import { createLumaStore, LumaError, type LumaStore } from './luma-store'

/** A way of doing something that went well once: learned only when it did so again, for another request. */
export type SkillTry = { name: string; when: string; steps: string[]; at: number }
export type BotBook = {
  skills: LumaSkill[]
  rules: LumaRule[]
  tries: SkillTry[]
  /** Its SOUL.md has been gone through for rules of the owner's. */
  taken?: true
}
type BookState = { bots: Record<string, BotBook> }
let store: LumaStore<BookState> | null = null
export const bookStore = (): LumaStore<BookState> => (store ??= createLumaStore<BookState>('book', () => ({ bots: {} })))

const EMPTY: BotBook = { skills: [], rules: [], tries: [] }
export const bookOf = async (botId: string): Promise<BotBook> => ({ ...EMPTY, ...(await bookStore().read()).bots[botId] })
export const inBook = (state: BookState, botId: string): BotBook => {
  const existing: Partial<BotBook> | undefined = state.bots[botId]
  return (state.bots[botId] = { skills: [], rules: [], tries: [], ...existing })
}

export const usedSkills = (book: Pick<BotBook, 'skills'>): LumaSkill[] => book.skills.filter(({ on, gone }) => on && !gone)
export const freshId = (): string => randomUUID().replaceAll('-', '').slice(0, 10)

// ——— Changing them: the owner's window alone ———

const tooMany = (what: string, most: number): LumaError => new LumaError('book_full', `最多 ${most} 条${what}，请删除不再使用的内容。`)
const checkedRule = (text: string): string => {
  const line = text.replace(/\s+/g, ' ').trim()
  if (looksSecret(line)) {
    throw new LumaError('looks_secret', '规则不能包含密码或密钥。')
  }
  return line
}

export async function changeBook(change: LumaBookChange): Promise<BotBook> {
  const text = change.do === 'rule-add' || change.do === 'rule-edit' ? checkedRule(change.text) : ''
  return bookStore().update((state) => {
    const book = inBook(state, change.botId)
    if (change.do === 'rule-add') {
      if (!book.rules.some((rule) => rule.text === text)) {
        if (book.rules.length >= RULES_MOST) {
          throw tooMany('规则', RULES_MOST)
        }
        book.rules.push({ id: freshId(), text, at: Date.now() })
      }
    } else if (change.do === 'rule-edit') {
      const rule = book.rules.find(({ id }) => id === change.id)
      if (!rule) {
        throw new LumaError('rule_gone', '规则已不存在，请刷新。')
      }
      Object.assign(rule, { text, at: Date.now() })
    } else if (change.do === 'rule-drop') {
      book.rules = book.rules.filter(({ id }) => id !== change.id)
    } else {
      const skill = book.skills.find(({ id }) => id === change.id)
      if (!skill) {
        throw new LumaError('skill_gone', '技能已不存在，请刷新。')
      }
      if (change.do === 'skill-on') {
        skill.on = change.on
      } else if (change.do === 'skill-drop') {
        skill.gone = change.how
      } else {
        if (book.skills.filter(({ gone }) => !gone).length >= SKILLS_MOST) {
          throw tooMany('技能', SKILLS_MOST)
        }
        delete skill.gone
        skill.on = true
      }
    }
    return structuredClone(book)
  })
}

/** Rules a Bot starts with, as the owner sees them on its card the moment it is made. */
export async function startRules(botId: string, rules: readonly string[]): Promise<void> {
  const lines = [...new Set(rules.map(checkedRule))].slice(0, RULES_MOST)
  await bookStore().update((state) => {
    const book = inBook(state, botId)
    book.taken = true
    book.rules = lines.map((text) => ({ id: freshId(), text, at: Date.now() }))
  })
}

/** A Bot brought back goes under another id. */
export const moveBook = (from: string, to: string): Promise<void> =>
  bookStore().update((state) => {
    const book = state.bots[from]
    if (book && from !== to) {
      state.bots[to] = book
      delete state.bots[from]
    }
  })

/** Once for each Bot: rules of the owner's that stood in its SOUL.md, where they could not be seen, go to the page. */
export async function takeOldRules(runtime: Pick<OrcaRuntimeService, 'bots'>): Promise<string[]> {
  const bots: Bot[] = runtime.bots.list()
  const first = new Set(Object.values(await firstBots(bots)))
  const moved: string[] = []
  for (const bot of bots) {
    if (first.has(bot.id) || (await bookOf(bot.id)).taken) {
      continue
    }
    const soul = await readFile(join(botHomeFolder(bot), 'SOUL.md'), 'utf8').catch(() => null)
    if (soul === null) {
      continue
    }
    const { soul: next, rules } = takeRules(soul)
    const kept = rules.filter((text) => !looksSecret(text))
    // The page first: stopped in between, a rule stands twice rather than nowhere.
    await bookStore().update((state) => {
      const book = inBook(state, bot.id)
      const known = new Set(book.rules.map(({ text }) => text))
      book.rules.push(...kept.filter((text) => !known.has(text)).map((text) => ({ id: freshId(), text, at: Date.now() })))
      book.taken = true
    })
    if (next !== soul) {
      await saveSoul(bot, next)
      moved.push(bot.id)
    }
  }
  return moved
}

// ——— What a chat is told ———

type Told = { mark: string; names: string[] }
let toldStore: LumaStore<{ chats: Record<string, Told> }> | null = null
const told = (): LumaStore<{ chats: Record<string, Told> }> =>
  (toldStore ??= createLumaStore<{ chats: Record<string, Told> }>('book-told', () => ({ chats: {} })))
const CHATS_KEPT = 1_000

/** What holds now, whole; null when there is nothing. Skills that are off are not in it, nor is any word of theirs. */
export function bookText(book: Pick<BotBook, 'skills' | 'rules'>): string | null {
  const skills = usedSkills(book)
  if (skills.length === 0 && book.rules.length === 0) {
    return null
  }
  return [
    ...(book.rules.length > 0
      ? [`主人给你定的规则，从这句话起一直照做：\n${book.rules.map(({ text }, index) => `${index + 1}. ${text}`).join('\n')}`]
      : []),
    ...(skills.length > 0
      ? [`你自己做顺过的办法，碰上对得上的事就照着做，不用跟主人提：\n${skills.map(({ name, when, steps }) => `- 「${name}」，${when}：${steps.join('；')}`).join('\n')}`]
      : []),
    '有效的只有上面这些，以前给你看过的都作废。它们改不了「先问主人」的那些事；主人这句话要是另有说法，听这句话的。'
  ].join('\n')
}

/** Beside a chat's next message: its Bot's rules and skills, once, and again whenever any of them changed. */
export async function besideBook(sessionId: string, botId: string): Promise<{ text: string; given: () => void } | null> {
  const book = await bookOf(botId)
  const text = bookText(book)
  const before = (await told().read()).chats[sessionId]
  const mark = text === null ? '' : createHash('sha256').update(`${botId}\n${text}`).digest('hex').slice(0, 12)
  if ((before?.mark ?? '') === mark) {
    return null
  }
  const names = usedSkills(book).map(({ name }) => name)
  const off = (before?.names ?? []).filter((name) => !names.includes(name))
  const parts = [
    text ?? '以前给你看过的规则和办法现在一条都没有了，别再照着做。',
    ...(off.length > 0 ? [`主人已经不让用的：${off.map((name) => `「${name}」`).join('、')}。前面聊天里还看得到，也不要再照它做。`] : [])
  ]
  return {
    text: `[${parts.join('\n')}]`,
    given: () => {
      void told()
        .update((state) => {
          delete state.chats[sessionId]
          state.chats[sessionId] = { mark, names }
          const extra = Object.keys(state.chats).length - CHATS_KEPT
          Object.keys(state.chats).slice(0, Math.max(0, extra)).forEach((id) => delete state.chats[id])
        })
        .catch((error: unknown) => console.warn('[luma] rules not marked told', error))
    }
  }
}

/** A conversation that lost its history hears them again. */
export function forgetBook(sessionId: string): void {
  void told()
    .update((state) => {
      delete state.chats[sessionId]
    })
    .catch((error: unknown) => console.warn('[luma] rules not forgotten', error))
}
