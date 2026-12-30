// Which files a turn made for the owner, by what it wrote and what its last words name. The chat's cards and the
// page of everything made read the same rules, so one never shows what the other leaves out.

const WRITES = /write|create|edit|patch|save|replace/i
const PATH_FIELDS = ['file_path', 'filePath', 'path', 'target_file', 'filename', 'notebook_path']
const PATCHED = /^\*\*\* (?:Add|Update) File: (.+)$/gm

/** The files one tool call wrote, as its input names them; one that was refused or went wrong wrote none. */
export function writtenPaths(call: { name: string; input: unknown; state?: string | undefined }): string[] {
  if (call.state === 'failed' || !WRITES.test(call.name)) {
    return []
  }
  const { input } = call
  const patch = typeof input === 'string' ? input : undefined
  if (patch !== undefined) {
    return [...patch.matchAll(PATCHED)].map((match) => match[1]!.trim())
  }
  if (typeof input !== 'object' || input === null) {
    return []
  }
  const named = PATH_FIELDS.flatMap((field) => {
    const value: unknown = Reflect.get(input, field)
    return typeof value === 'string' && value.trim() ? [value.trim()] : []
  })
  const inner: unknown = Reflect.get(input, 'input') ?? Reflect.get(input, 'patch')
  return named.length > 0 || typeof inner !== 'string'
    ? named.slice(0, 1)
    : [...inner.matchAll(PATCHED)].map((match) => match[1]!.trim())
}

const TABLED = /\borca(?:\.cmd|\.exe)?\s+luma\s+table\b[\s\S]*?--file[\s=]+(?:'([^'\n]+)'|"([^"\n]+)"|(\S+))/g
/** Tables a command made with Lumako's own `luma table`, by path as given; whether it worked is for the disk to say. */
export function tablePaths(call: { input: unknown }): string[] {
  const command: unknown = typeof call.input === 'object' && call.input !== null ? (Reflect.get(call.input, 'command') ?? Reflect.get(call.input, 'CommandLine') ?? Reflect.get(call.input, 'cmd')) : undefined
  const text = Array.isArray(command) ? command.join(' ') : typeof command === 'string' ? command : ''
  return [...text.matchAll(TABLED)].map(([, single, double, bare]) => (single ?? double ?? bare)!)
}

const HANDED = /\.(xlsx?|csv|tsv|ods|pdf|docx?|rtf|odt|pptx?|md|txt|html?|png|jpe?g|webp|gif|svg|heic|zip|7z|rar|mp[34]|m4a|wav|mov|mkv|exe|msi|bat|cmd|ps1|vbs|hta|lnk)$/i
/** Parts of a program, shown only when the reply itself speaks of them. */
const PARTS = /\.(bat|cmd|ps1|vbs|hta|lnk)$/i
const NAMED_FILE =
  /(?:\]\(<?|[`「“"'\s(（：:，。；、！？!?,;=>|~—…]|^)((?:[A-Za-z]:[\\/]|\.{0,2}[\\/]|~[\\/])?[^\s`「」“”"'()（）<>|*?：，。；、！？…]+\.[A-Za-z0-9]{2,5})(?=[`」”"'\s)）>，。；、.！？!?,;：:|~—】》』〉’…]|$)/gm
/** A name with marks right around it: bold, italic, or any pair of quotes or brackets. The marks are no part of it. */
const ENDING = String.raw`[^\n*]*?[^\s*]\.[A-Za-z0-9]{2,5}`
const WRAPPED: readonly RegExp[] = [
  new RegExp(String.raw`\*{1,3}(${ENDING})\*{1,3}`, 'g'),
  // Inside a word an underscore is part of a name: a_b.csv, __init__.py.
  new RegExp(String.raw`(?<![A-Za-z0-9_])_{1,3}(?=[^\s_])(${ENDING})_{1,3}(?![A-Za-z0-9_])`, 'g'),
  ...['【】', '《》', '『』', '〈〉', '“”', '‘’', '""', "''", '（）', '()', '[]', '~~'].map(
    (pair) => {
      const [open, close] = [...pair].map((mark) => (/[()[\]]/.test(mark) ? `\\${mark}` : mark))
      const inside = `[^\\n${open}${close}]`
      return new RegExp(`${open}+(${inside}*?(?!\\s)${inside}\\.[A-Za-z0-9]{2,5})${close}+`, 'g')
    }
  )
]
/** 「好了,表格.xlsx」 may be one name, or words and then one: both are looked for. */
const partOf = (name: string): string[] => {
  const tail = /[,!—~=]([^,!—~=\\/]+)$/.exec(name)?.[1]
  return tail && !/^\s*\./.test(tail) ? [name, tail.trim()] : [name]
}
/** Marked as one name, so a space in it is part of it. */
const MARKED_FILE = /\]\(<([^<>\n]+\.[A-Za-z0-9]{2,5})>\)|`([^`\n]+\.[A-Za-z0-9]{2,5})`|「([^「」\n]+\.[A-Za-z0-9]{2,5})」/g
/** A bot's own notes to itself, never something it hands over. */
const OWN_NOTES = /(?:^|[\\/])memory[\\/][^\\/]+\.md$|(?:^|[\\/])(?:SOUL|MEMORY|AGENTS|CLAUDE|GEMINI|README)\.md$|[\\/]te?mp[\\/]|(?:^|[\\/])\.[^\\/]+[\\/]/i

const SHOWN_PAGE = /^ {0,3}::orca-visual\{[^}\n]*?\bfile="([^"\n]+)"[^}\n]*\}[ \t]*\r?$/gm
const nameOf = (path: string): string => path.split(/[\\/]/).pop()?.toLowerCase() ?? ''
/** Pages a reply shows in its own words. They are how it was said, not something made for the owner. */
export const shownPages = (text: string): string[] => [...text.matchAll(SHOWN_PAGE)].map((match) => nameOf(match[1]!))
/** Where such pages are written (ORCA_CHAT_SCRATCH_DIR). */
export const inScratch = (path: string): boolean => /[\\/]chat-scratch[\\/]/i.test(path)

/** Files a finished reply names, then documents its turn wrote, each once. `shown`: pages its turn showed in place. */
export function handedPaths(said: string, wrote: readonly string[], shown: readonly string[] = []): string[] {
  const pages = new Set([...shown, ...shownPages(said)])
  const given = said.replace(SHOWN_PAGE, '')
  // A path in a link is taken as it stands; everywhere else the marks go first.
  const unwrapped: string[] = []
  const text = WRAPPED.reduce(
    (words, pattern) =>
      words.replace(pattern, (all: string, name: string, at: number, whole: string) => {
        if (whole[at - 1] === ']' || (all.startsWith('[') && whole[at + all.length] === '(') || /[<>`]/.test(name)) {
          return all
        }
        unwrapped.push(name)
        return ` ${name} `
      }),
    given
  )
  const written = wrote.filter((path) => !pages.has(nameOf(path)))
  const marked = [...text.matchAll(MARKED_FILE)].flatMap(([, link, code, quoted]) => (link ?? code ?? quoted)!.trim())
  const spaced = marked.filter((name) => /\s/.test(name))
  // The whole of what was in bold may be the name, or only its end: both are looked for.
  const maybe = unwrapped.map((name) => name.trim()).filter((name) => /[\s（）()，、：；。「」“”]/.test(name))
  const named = [...[...text.matchAll(NAMED_FILE)].map((match) => match[1]!).filter((name) => !spaced.some((whole) => whole.endsWith(` ${name}`))), ...spaced, ...maybe].flatMap(partOf).map((name) => {
    try {
      return decodeURI(name)
    } catch {
      return name
    }
  })
  const seen = new Map<string, string>()
  const spokenOf = named.some((path) => HANDED.test(path) && !OWN_NOTES.test(path))
  const spoken = new Set(named.map(nameOf))
  for (const path of [...named, ...written.filter((path) => !spokenOf || !PARTS.test(path) || spoken.has(nameOf(path)))]) {
    const name = nameOf(path)
    if (!pages.has(name) && HANDED.test(path) && !OWN_NOTES.test(path) && !/^https?:/i.test(path)) {
      // The longer spelling of one file name says where it is.
      const known = seen.get(name)
      if (!known || path.length > known.length) {
        seen.set(name, path)
      }
    }
  }
  return [...seen.values()]
}
