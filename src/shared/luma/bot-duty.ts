// What a Bot is for, in its own SOUL.md: four short sections. The first says what it mainly does, never what alone it
// may do: whatever the owner asks it for itself, it does (main/luma/luma-rules.ts).
export const DUTY_HEADING = '主要管'
/** What that section was called while a Bot was held to it; one still called so means the same. */
export const OLD_DUTY_HEADING = '只管一件事'
export const isDutyHeading = (heading: string): boolean => heading === DUTY_HEADING || heading === OLD_DUTY_HEADING
export const SOUL_SECTIONS = {
  job: DUTY_HEADING,
  never: '不做什么',
  voice: '说话方式',
  wake: '什么时候醒'
} as const
export type SoulSection = keyof typeof SOUL_SECTIONS
export type SoulWords = { job: string } & Partial<Record<Exclude<SoulSection, 'job'>, string>>

const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim()

/** Said in one breath, 「；」 or a new line between two rules. */
const bullets = (text: string): string[] =>
  text
    .split(/[\n；;]+/)
    .map((line) => oneLine(line).replace(/^[-*•]\s*|[。.]$/g, ''))
    .filter(Boolean)

/** Once written under what every Bot never does; no Bot turns the owner away any more. */
export const OLD_NEVER = '不归上面管的事，被要求也不做；说一两句大概，再指给管它的 Bot。旁边的事归别的 Bot'
/** What every Bot was told until test22; those that have it keep it. */
export const OLD_ALWAYS_NEVER = '没有主人点头，不删除、不花钱、不把内容发到外面'
export const ALWAYS_NEVER = '没有主人点头，不花钱'
const USUAL = { voice: '先说结论，简短，说人话', wake: '主人找我说话时；别的 Bot 来问我管的事时' }

const list = (lines: readonly string[]): string => lines.map((line) => `- ${line}。`).join('\n')

/** One section's text as SOUL.md holds it. */
export function sectionText(section: SoulSection, words: string): string {
  return section === 'job'
    ? oneLine(words)
    : list(section === 'never' ? [...new Set([...bullets(words), ALWAYS_NEVER])] : bullets(words))
}

const sections = (words: SoulWords): string =>
  [
    `## ${SOUL_SECTIONS.job}\n\n${sectionText('job', words.job)}`,
    `## ${SOUL_SECTIONS.never}\n\n${sectionText('never', words.never ?? '')}`,
    `## ${SOUL_SECTIONS.voice}\n\n${sectionText('voice', words.voice || USUAL.voice)}`,
    `## ${SOUL_SECTIONS.wake}\n\n${sectionText('wake', words.wake || USUAL.wake)}`
  ].join('\n\n')

/** Lines nobody but Lumako writes into a SOUL.md: one of them there, and the headings around it are ours too. */
export const wroteSections = (soul: string): boolean => {
  const ours = new Set([ALWAYS_NEVER, OLD_ALWAYS_NEVER, OLD_NEVER, ...bullets(USUAL.voice), ...bullets(USUAL.wake)].map((line) => `- ${line}。`))
  return soul.split(/\r?\n/).some((line) => ours.has(line))
}

/** SOUL.md for a new Bot: the owner's words about what it is for, and what follows from them. */
export const dutySoul = (name: string, words: string | SoulWords): string =>
  `# ${name}\n\n${sections(typeof words === 'string' ? { job: words } : words)}\n`

const sectionPattern = (heading: string): RegExp =>
  new RegExp(`(^|\\n)##[ \\t]*${heading === DUTY_HEADING ? `(?:${DUTY_HEADING}|${OLD_DUTY_HEADING})` : heading}[ \\t]*\\r?\\n([\\s\\S]*?)(?=\\r?\\n##? |$)`)

/** What one section says now, or null when SOUL.md has no such section. */
export function readSection(soul: string, section: SoulSection): string | null {
  return sectionPattern(SOUL_SECTIONS[section]).exec(soul)?.[2]?.trim() ?? null
}

/** What this Bot mainly does, or null when nobody has said. */
export function dutyOf(soul: string | null | undefined): string | null {
  const said = soul ? readSection(soul, 'job') : null
  return said ? oneLine(said.replace(/^\s*[-*]\s+/gm, '')) || null : null
}

const INTRO = /^(\s*(?:# .*\r?\n)?\s*)([^#\s][^\n]*(?:\r?\n(?!\s*\r?\n|#)[^\n]+)*)/
// Orca's starter line, and what a Bot wrote of itself from it: neither is a word of the owner's.
const UNSAID = /^(?:Describe .+ here: what it is for|I['’]m .+, an assistant bot in Orca\b)/

/** What a Bot with no such section says of itself, under its name. */
export function introOf(soul: string | null | undefined): string | null {
  const said = INTRO.exec(soul ?? '')?.[2]
  return said && !UNSAID.test(said) ? oneLine(said) || null : null
}

/** What it is for, as the owner should read it: what it mainly does, else what it says of itself. */
export const purposeOf = (soul: string | null | undefined): string | null => dutyOf(soul) ?? introOf(soul)

/** What it is for in a line: a duty may be written out in full, and its first sentence says what it covers. */
export const gistOf = (duty: string): string => duty.trim().split(/[。；;\n]/, 1)[0]!

/** SOUL.md with that line in new words, and still without a duty. */
export const withIntro = (soul: string, words: string): string =>
  introOf(soul) && oneLine(words) ? soul.replace(INTRO, (_all, before: string) => `${before}${oneLine(words)}`) : soul

const STARTER = /\r?\n*Describe .+ here: what it is for, how it talks, and what it must never do\.\s*/

/** SOUL.md with one section in new words; everything else in it stays. */
export function withSection(soul: string, name: string, section: SoulSection, words: string): string {
  const pattern = sectionPattern(SOUL_SECTIONS[section])
  if (section === 'job') {
    return withDuty(soul, name, words)
  }
  const text = `## ${SOUL_SECTIONS[section]}\n\n${sectionText(section, words)}`
  return pattern.test(soul)
    ? soul.replace(pattern, (_all, before: string) => `${before}${text}\n`)
    : `${soul.replace(STARTER, '\n').trimEnd() || `# ${name}`}\n\n${text}\n`
}

/** SOUL.md with the owner's new words for its duty; everything else in it stays. */
export function withDuty(soul: string, name: string, duty: string): string {
  const words = oneLine(duty)
  const pattern = sectionPattern(DUTY_HEADING)
  if (pattern.test(soul)) {
    return words
      ? soul.replace(pattern, (_all, before: string) => `${before}## ${DUTY_HEADING}\n\n${words}\n`)
      : soul.replace(pattern, (_all, before: string) => before)
  }
  if (!words) {
    return soul
  }
  const kept = soul.replace(STARTER, '\n').trimEnd()
  return `${kept || `# ${name}`}\n\n${sections({ job: words })}\n`
}
