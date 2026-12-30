// Where cards stand in a reply, and the plain words that stand for one wherever it can't be drawn. Nobody is ever
// shown a card's braces: not while it arrives, not when it is broken, not in a list.
import { readCard, type LumaCard } from './card-format'

export type ReplyPart =
  | { is: 'text'; text: string }
  /** `n`: which card of this reply, by which its choice is kept. */
  | { is: 'card'; n: number; card: LumaCard; words: string }
  /** It was meant as a card and is none: its words, as plain text. */
  | { is: 'words'; n: number; text: string }

export const CARD_FENCE = 'lumako-card'
const FENCE = /^ {0,3}(`{3,}|~{3,})[ \t]*([^\s`{]*)[ \t]*(.*)$/
const NAMES = new Set([CARD_FENCE, 'lumako_card', 'lumakocard'])
/** Enough of a JSON block to tell whether it is a card. */
const TELLS = 160
const LOST = '卡片内容不完整，无法显示。'

const WORDS = /"(?:text|subtitle|status|label|value|title|note|trailing|detail|unit)"\s*:\s*("(?:[^"\\]|\\.)*")|"lines"\s*:\s*\[([^\]]*)\]/g
const STRING = /"(?:[^"\\]|\\.)*"/g

function unquote(json: string): string {
  try {
    return String(JSON.parse(json))
  } catch {
    return ''
  }
}
const noBraces = (text: string): string => text.replace(/[{}]/g, '').trim()

/** What a card says, in words: its own sentence for that, else the words found in it. */
export function cardWords(json: string): string {
  const own = /"fallbackText"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(json)?.[1]
  const said = own ? noBraces(unquote(own)) : ''
  if (said) {
    return said
  }
  const found = [...json.matchAll(WORDS)].flatMap(([, one, lines]) =>
    one ? [unquote(one)] : (lines?.match(STRING) ?? []).map(unquote)
  )
  return noBraces(found.map((words) => words.trim()).filter(Boolean).join('\n').slice(0, 2_000)) || LOST
}

/** Where the object starting at `from` ends; -1 while it is open. */
function endOfObject(text: string, from: number): number {
  let depth = 0
  let quoted = false
  for (let at = from; at < text.length; at += 1) {
    const mark = text[at]
    if (quoted) {
      if (mark === '\\') {
        at += 1
      } else if (mark === '"') {
        quoted = false
      }
    } else if (mark === '"') {
      quoted = true
    } else if (mark === '{') {
      depth += 1
    } else if (mark === '}' && --depth === 0) {
      return at + 1
    }
  }
  return -1
}

const surface = /^\s*\{\s*(?:"version"\s*:\s*"[^"]*"\s*,\s*)?"createSurface"\s*:/
/** Meant as one of ours, whatever block it was put in. */
const isOurs = (json: string): boolean =>
  surface.test(json) && !/"catalogId"\s*:\s*"(?!https:\/\/lumako\.app\/)/.test(json)
/** Could still turn out to be one. */
const mayBe = (json: string): boolean => json.trim() === '' || (json.length < TELLS && /^\s*\{\s*(?:$|"(?:$|v|c))/.test(json))

export type CardSplit = {
  parts: ReplyPart[]
  /** A card is being written right now. */
  arriving: boolean
}

/** `live`: words are still arriving, so what may become a card is held back. */
export function splitCards(given: string, live = false): CardSplit {
  const text = given.replaceAll('\r\n', '\n')
  if (!text.includes('{') && !(live && /[`~]/.test(text))) {
    return { parts: text ? [{ is: 'text', text }] : [], arriving: false }
  }
  const parts: ReplyPart[] = []
  let n = 0
  let kept = ''
  const endText = (): void => {
    if (kept.trim()) {
      parts.push({ is: 'text', text: kept.replace(/^\n+|\s+$/g, '') })
    }
    kept = ''
  }
  const place = (json: string): void => {
    endText()
    const card = readCard(json)
    const words = cardWords(json)
    parts.push(card ? { is: 'card', n, card, words } : { is: 'words', n, text: words })
    n += 1
  }
  const done = (arriving: boolean): CardSplit => {
    endText()
    return { parts, arriving }
  }
  let at = 0
  while (at < text.length) {
    const cut = text.indexOf('\n', at)
    const end = cut === -1 ? text.length : cut + 1
    const line = text.slice(at, end).replace(/\r?\n$/, '')
    const last = cut === -1
    const fence = FENCE.exec(line)
    if (live && last && /^ {0,3}(?:`{1,2}|~{1,2})$/.test(line)) {
      return done(false)
    }
    if (fence) {
      const [, marks, name, rest] = fence as unknown as [string, string, string, string]
      const info = name.toLowerCase()
      const named = NAMES.has(info)
      const could = named || info === '' || info === 'json'
      const from = end - (cut === -1 ? 0 : 1) - rest.length
      const start = rest ? from : end
      const close = new RegExp(`^[ \\t]*${marks[0]}{${marks.length},}[ \\t]*$`, 'm')
      const body = text.slice(start)
      if (live && last && !rest && [...NAMES, 'json'].some((known) => known.startsWith(info))) {
        return done(named)
      }
      const shut = close.exec(body)
      const inside = shut ? body.slice(0, shut.index) : body
      if (could && (named || isOurs(inside))) {
        const opens = inside.indexOf('{')
        const whole = opens === -1 ? -1 : endOfObject(inside, opens)
        if (live && whole === -1 && !shut) {
          return done(true)
        }
        place(whole === -1 ? inside : inside.slice(opens, whole))
        // Some close it on the line the object ends on, and some never do.
        const after = whole === -1 ? '' : inside.slice(whole)
        const stuck = /^[ \t]*[`~]{3,}[ \t]*(?:\n|$)/.exec(after)
        at = stuck ? start + whole + stuck[0].length : shut ? start + shut.index + shut[0].length + 1 : start + (whole === -1 ? inside.length : whole)
        continue
      }
      if (live && !shut && could && mayBe(inside)) {
        return done(false)
      }
      const past = shut ? start + shut.index + shut[0].length + 1 : text.length
      kept += text.slice(at, past)
      at = past
      continue
    }
    if (/^\s*\{/.test(line)) {
      const body = text.slice(at)
      const opens = body.indexOf('{')
      if (isOurs(body)) {
        const whole = endOfObject(body, opens)
        if (live && whole === -1) {
          return done(true)
        }
        place(whole === -1 ? body : body.slice(opens, whole))
        at += whole === -1 ? body.length : whole
        continue
      }
      if (live && mayBe(body)) {
        return done(false)
      }
    }
    kept += text.slice(at, end)
    at = end
  }
  return done(false)
}

/** The reply with each card as its words: for copying, for lists of files, for another Bot. */
export function cardsAsWords(text: string): string {
  text = text.replace(/^`{3}lumako-page\b[\s\S]*/m, '页面')
  const { parts } = splitCards(text)
  return parts.every(({ is }) => is === 'text') ? text : parts.map((part) => (part.is === 'card' ? part.words : part.text)).join('\n\n')
}

/** One flattened and maybe cut line of a reply, as lists of chats hold it. */
export function cardsInLine(line: string): string {
  const at = line.search(/(?:`{3,}\s*)?(?:lumako[-_]?(?:card|page)\b|(?:json\s*)?\{\s*"(?:version|createSurface)")/)
  if (at === -1) {
    return line
  }
  const before = line.slice(0, at).trim()
  const own = /"fallbackText"\s*:\s*"((?:[^"\\]|\\.)*)/.exec(line)?.[1]
  return before || (own && noBraces(unquote(`"${own}"`))) || '已发送卡片'
}
