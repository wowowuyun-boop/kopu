// What one Bot has learned to do and what the owner told it to keep to: said in one place for the window and the
// backend. Kept in Lumako's own data (main/luma/luma-book.ts), never in the Bot's folder, where it could write itself.
import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { dutySoul, OLD_ALWAYS_NEVER, OLD_NEVER, readSection, SOUL_SECTIONS } from './bot-duty'
import type { LumaFace } from './faces'

export const SKILLS_MOST = 20
export const RULES_MOST = 30
export const RULE_CHARS = 120
export const SKILL_NAME_CHARS = 16
const SKILL_WHEN_CHARS = 40
export const STEPS_MOST = 6
const STEP_CHARS = 80

export type LumaSkill = {
  id: string
  name: string
  /** When it is of use. */
  when: string
  steps: string[]
  on: boolean
  at: number
  /** The owner took it back or deleted it; kept so it can come back, and so the same is not learned again. */
  gone?: 'undone' | 'deleted'
}
export type LumaRule = { id: string; text: string; at: number }

/** How far a Bot may go unasked. `work`: 「不用问」 as Lumako means it. `all`: nothing is asked any more. `unchecked`: it
 *  runs on a model whose steps nobody checks yet. */
export type LumaReach = 'ask' | 'work' | 'all' | 'unchecked'

export type LumaBook = { skills: LumaSkill[]; rules: LumaRule[]; reach: LumaReach }

/** The lines under 「每个 Bot 都守的」. They say what is really held to at this level, never more. */
export const ALWAYS_KEPT: Record<LumaReach, readonly string[]> = {
  ask: ['写入文件、运行程序前需确认', '删除、发布、付费、修改系统设置和修改工作区外文件前需确认'],
  work: ['工作区内免确认。修改工作区外文件和系统设置前需确认', '删除、发布和付费前需确认'],
  all: [
    '由模型自行判断并直接执行，仅在使用付费工具和连接应用前确认',
    '无法访问其他 Bot 的记忆和你的登录信息'
  ],
  unchecked: ['当前模型可能在未经确认的情况下删除、发布或付费']
}

export const PROPOSAL_WHY = ['asked', 'always', 'repeat', 'other'] as const
export type LumaProposalWhy = (typeof PROPOSAL_WHY)[number]
export type LumaMadeStatus = 'pending' | 'created' | 'declined'

/** A Bot proposed or made for the owner, as its card in the chat shows it. */
export type LumaMade = {
  id: string
  status: LumaMadeStatus
  /** Null before creation or once deleted. */
  botId: string | null
  name: string
  job: string
  /** Cub face shown on the card before creation and assigned when created. */
  face: LumaFace | null
  /** Kept for compatibility; rules are shown on the Bot's own 「规则」 page, not on this card. */
  rules: string[]
  /** The owner has talked with it, so deleting it loses a chat. */
  talked: boolean
  /** Snapshot kept when deleted, so 「恢复」 can bring it back. */
  kept: boolean
}

const id = () => z.string().min(1).max(200)
const text = (max: number) => z.string().trim().min(1).max(max)

export const LumaBookOf = lazyZodSchema(() => z.object({ botId: id() }))
export const LumaBookChange = lazyZodSchema(() =>
  z.discriminatedUnion('do', [
    z.object({ do: z.literal('rule-add'), botId: id(), text: text(RULE_CHARS) }),
    z.object({ do: z.literal('rule-edit'), botId: id(), id: id(), text: text(RULE_CHARS) }),
    z.object({ do: z.literal('rule-drop'), botId: id(), id: id() }),
    z.object({ do: z.literal('skill-on'), botId: id(), id: id(), on: z.boolean() }),
    z.object({ do: z.literal('skill-drop'), botId: id(), id: id(), how: z.enum(['undone', 'deleted']) }),
    z.object({ do: z.literal('skill-back'), botId: id(), id: id() })
  ])
)
export type LumaBookChange = z.infer<typeof LumaBookChange>

/** What a Bot says it can do now. Checked, and learned only once the turn is over (main/luma/luma-learn.ts). */
export const LumaSkillTry = lazyZodSchema(() =>
  z.object({
    callerSessionId: id(),
    name: text(SKILL_NAME_CHARS),
    when: text(SKILL_WHEN_CHARS),
    steps: z.array(text(STEP_CHARS)).min(1).max(STEPS_MOST)
  })
)

export const OFFER_WHY = ['always', 'repeat', 'other'] as const
/** A Bot asks whether a kind of thing should be part of its duty. */
export const LumaBotOffer = lazyZodSchema(() =>
  z.object({
    callerSessionId: id(),
    why: z.enum(OFFER_WHY),
    kind: text(12),
  })
)
export const LumaMadeAccept = lazyZodSchema(() =>
  z.object({ id: id(), agent: z.enum(['dsh', 'codex', 'antigravity']).optional() })
)
export const LumaMadeRef = lazyZodSchema(() => z.object({ id: id() }))
export const LumaMadeKeep = lazyZodSchema(() => z.union([z.object({ id: id() }), z.object({ botId: id() })]))

const bulletsOf = (section: string | null): string[] =>
  (section ?? '').split(/\r?\n/).flatMap((line) => /^\s*[-*]\s+(.*\S)\s*$/.exec(line)?.[1] ?? [])
const plain = (line: string): string => line.replace(/[。.\s]+$/, '').trim()

/** What a SOUL.md held of the owner's before rules had a page of their own, taken out of it; Lumako's own lines there
 *  stay. The owner could neither see nor change them where they were. */
export function takeRules(soul: string): { soul: string; rules: string[] } {
  const usual = dutySoul('x', 'x')
  const rules: string[] = []
  let next = soul
  for (const section of ['voice', 'never'] as const) {
    const ours = new Set([...bulletsOf(readSection(usual, section)).map(plain), OLD_ALWAYS_NEVER, OLD_NEVER])
    const theirs = bulletsOf(readSection(next, section)).filter((line) => !ours.has(plain(line)) && [...plain(line)].length <= RULE_CHARS)
    if (theirs.length === 0) {
      continue
    }
    rules.push(...theirs.map(plain))
    const gone = new Set(theirs)
    let inside = false
    next = next
      .split('\n')
      .filter((raw) => {
        const line = raw.trimEnd()
        if (/^##? /.test(line)) {
          inside = line.replace(/^##[ \t]*/, '').trim() === SOUL_SECTIONS[section]
        }
        const said = /^\s*[-*]\s+(.*\S)\s*$/.exec(line)?.[1]
        return !(inside && said !== undefined && gone.has(said))
      })
      .join('\n')
    if (!readSection(next, section)) {
      next = next.replace(new RegExp(`(^|\\n)##[ \\t]*${SOUL_SECTIONS[section]}[ \\t]*\\r?\\n(?:[ \\t]*\\r?\\n)*`), '$1')
    }
  }
  return { soul: next, rules: [...new Set(rules)].slice(0, RULES_MOST) }
}

/** Said in one breath, 「；」 or a new line between two. */
export const linesOf = (words: string | undefined): string[] =>
  (words ?? '')
    .split(/[\n；;|]+/)
    .map((line) => plain(line.replace(/^\s*(?:[-*•]|\d+[.、])\s*/, '')))
    .filter(Boolean)
