// 把 Bot 的一段回答拆成：正文、单独成行的网址（做成小卡）、单独成行的图片（合成一组）。
export type LumaLink = { url: string; title: string; note: string }
export type LumaPart =
  | { kind: 'text'; text: string }
  | { kind: 'links'; links: LumaLink[] }
  | { kind: 'pictures'; paths: string[] }

const LEAD = String.raw`^\s*(?:[-*+]|\d+[.)、])?\s*`
const URL = String.raw`https?:\/\/[^\s<>()\[\]"'，。；、）】」]+(?:\([^\s<>()]*\)[^\s<>()\[\]"'，。；、）】」]*)*`
const NOTE = String.raw`(?:\s*(?:[-–—:：,，]|\s)\s*(.{1,120}?))?\s*$`
/** `- [title](url) — note`, bold or not. */
const NAMED = new RegExp(`${LEAD}(?:\\*\\*|__)?\\[([^\\]]+)\\]\\((${URL})(?:\\s+"[^"]*")?\\)(?:\\*\\*|__)?${NOTE}`)
/** `title：url` or a bare address on a line of its own. */
const BARE = new RegExp(`${LEAD}(?:([^\\s\`|<\\[][^\`|<\\[]{0,60}?)\\s*[:：]\\s*)?<?(${URL})>?\\s*$`)
const PICTURE = /^\s*(?:[-*+]\s+)?!\[[^\]]*\]\(<?([^)>]+?)>?(?:\s+"[^"]*")?\)\s*$/
const PLAIN = /[*_`]/g

export function hostOf(url: string): string {
  try {
    return new globalThis.URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

/** Only an address the bot gave a line of its own is a card; one inside a sentence stays a link. */
export function readLinkLine(line: string): LumaLink | null {
  const named = NAMED.exec(line)
  if (named) {
    const [, title, url, note] = named
    // More words than a note, or a second link, is a sentence.
    return note && /https?:\/\/|\]\(/.test(note)
      ? null
      : { url: url!, title: title!.replace(PLAIN, '').trim(), note: (note ?? '').replace(PLAIN, '').trim() }
  }
  const bare = BARE.exec(line)
  return bare ? { url: bare[2]!, title: (bare[1] ?? '').replace(PLAIN, '').trim(), note: '' } : null
}

export function resultParts(text: string): LumaPart[] {
  const parts: LumaPart[] = []
  let words: string[] = []
  let fenced = false
  const endWords = (): void => {
    const said = words.join('\n').trim()
    if (said) {
      parts.push({ kind: 'text', text: said })
    }
    words = []
  }
  for (const line of text.split('\n')) {
    if (/^\s*(?:```|~~~)/.test(line)) {
      fenced = !fenced
      words.push(line)
      continue
    }
    const picture = fenced ? null : PICTURE.exec(line)?.[1]
    const link = fenced || picture ? null : readLinkLine(line)
    if (!picture && !link) {
      words.push(line)
      continue
    }
    // Blank lines between two cards don't part them.
    if (words.some((word) => word.trim())) {
      endWords()
    }
    words = []
    const last = parts.at(-1)
    if (picture) {
      let path = picture
      try {
        path = decodeURI(picture)
      } catch {
        // Written as it is on disk.
      }
      if (last?.kind === 'pictures') {
        last.paths.push(path)
      } else {
        parts.push({ kind: 'pictures', paths: [path] })
      }
    } else if (link) {
      if (last?.kind === 'links') {
        last.links.push(link)
      } else {
        parts.push({ kind: 'links', links: [link] })
      }
    }
  }
  endWords()
  return parts
}
