// 长回答：多长算长，回来时停在哪儿，在右边打开时叫什么。

import { proseOf } from './long-blocks'

const LONG_CHARS = 500
const LONG_WITH_HEADS = 200
const HEADING = /^#{1,4}\s+(.+)$/m

/** Long enough to read from its first line, in a roomier bubble. Code and tables don't count: they fold by themselves. */
export function isLongSaid(text: string): boolean {
  if (text.length <= LONG_WITH_HEADS) {
    return false
  }
  const prose = proseOf(text)
  return prose.length > LONG_CHARS || (prose.length > LONG_WITH_HEADS && HEADING.test(prose))
}

/** What a long answer is called beside the chat: its first heading, if it has one. */
export function longTitle(text: string, who: string): string {
  const heading = HEADING.exec(text)?.[1]?.replace(/[*_`#]/g, '').trim()
  return heading ? heading.slice(0, 24) : `${who}的回答`
}

/** A little of what came before stays in sight above the answer. */
const ABOVE = 24

/** Where the chat rests: at its end, or at the first line of a last answer too tall to be seen whole. */
export function restAt(
  box: { scrollHeight: number; clientHeight: number },
  answer: { top: number; height: number } | null
): number {
  const end = Math.max(0, box.scrollHeight - box.clientHeight)
  return answer && answer.height > box.clientHeight - ABOVE ? Math.min(end, Math.max(0, answer.top - ABOVE)) : end
}
