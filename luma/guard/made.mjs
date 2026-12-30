// Which programs a Bot made itself, so the owner can be offered to run them from the chat. A program counts only as
// it was when the Bot finished it: written word for word by its own tools, or built from source by a command that
// fetched nothing. Whatever is unclear is not recorded, and then the owner gets its folder, as before.
import { createHash } from 'node:crypto'
import { appendFileSync, closeSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'

/** What Windows runs on a double click, of the kinds a Bot makes. */
export const RUNNABLE = /\.(exe|bat|cmd|vbs|hta)$/i
const PARTS = /\.(exe|dll|bat|cmd|vbs|vbe|hta|ps1|psm1|js|jse|wsf|py|pyw|com|scr|msi|jar|lnk)$/i
const BUILDS = /\bcsc(?:\.exe)?\b|\bvbc(?:\.exe)?\b|\bdotnet(?:\.exe)?\s+(?:build|publish|msbuild)\b|\bmsbuild\b|\bgo(?:\.exe)?\s+build\b|\bcargo\s+build\b|\bg(?:cc|\+\+)\b|\bclang\b|\bcl(?:\.exe)?\s+\/|\bpyinstaller\b|-OutputAssembly\b|\biexpress\b/i
const FETCHES = /\b(?:curl|wget|iwr|irm|aria2c|bitsadmin|certutil|ftp|sftp|scp|winget|choco|scoop|npx|npm|pnpm|yarn|pip3?|gh)(?:\.exe|\.cmd)?\b|Invoke-(?:WebRequest|RestMethod)|Start-BitsTransfer|WebClient|HttpClient|Download(?:File|String|Data)|XMLHTTP|WinHttp|\bgit(?:\.exe)?\s+(?:clone|pull|fetch|submodule)\b|\\\\\\\\[\w.-]+\\/i
/** Names of formats, which look like addresses and are never visited. */
const NAMESPACES = /https?:\/\/(?:schemas\.(?:microsoft|openxmlformats|android)\.(?:com|org)|www\.w3\.org)\b[^\s"'<>]*/gi
const ADDRESS = /\b(?:https?|ftp):\/\/(?!localhost\b|127\.0\.0\.1\b)/i
const BRINGS = /\b(?:Copy-Item|copy|cp|cpi|xcopy|robocopy|Move-Item|move|mv|mi|Rename-Item|ren|rni|Expand-Archive|tar|7z|unzip|FromBase64String|certutil)\b/i
const MOST_BYTES = 200 * 1024 * 1024
const MOST_SEEN = 5_000

export function hashFile(path) {
  try {
    const info = statSync(path)
    if (!info.isFile() || info.size > MOST_BYTES) return null
    const hash = createHash('sha256')
    const piece = Buffer.alloc(1024 * 1024)
    const file = openSync(path, 'r')
    try {
      for (let read = readSync(file, piece); read > 0; read = readSync(file, piece)) hash.update(piece.subarray(0, read))
    } finally {
      closeSync(file)
    }
    return hash.digest('hex')
  } catch {
    return null
  }
}

/** Whether words of a script or command reach for anything outside this computer. */
export const fetches = (text) => FETCHES.test(text) || ADDRESS.test(text.replace(NAMESPACES, ''))

/** The mark Windows leaves on a file that came from the web or a mail. */
export function fromTheWeb(path) {
  try {
    return /ZoneId\s*=\s*[34]/i.test(readFileSync(`${path}:Zone.Identifier`, 'utf8'))
  } catch {
    return false
  }
}

const SCRIPT = /[^\s"'`<>|*?;,(){}[\]=]+\.(?:ps1|psm1|bat|cmd|py|js|mjs|cjs|sh)\b/gi
const QUOTED_SCRIPT = /["']([^"'\n]+\.(?:ps1|psm1|bat|cmd|py|js|mjs|cjs|sh))["']/gi
const textOf = (path) => {
  try {
    return statSync(path).size > 500_000 ? null : readFileSync(path, 'utf8')
  } catch {
    return ''
  }
}

/** A command with the scripts it names, as far as they are there; null when one is too long to read. */
function wholeText(script, cwd, folders) {
  const names = new Set([...Array.from(script.matchAll(QUOTED_SCRIPT), ([, name]) => name), ...(script.match(SCRIPT) ?? [])])
  const texts = [script]
  for (const name of names) {
    for (const folder of [cwd, ...folders]) {
      const text = textOf(resolve(folder, name))
      if (text === null) return null
      if (text) {
        texts.push(text)
        break
      }
    }
  }
  return texts.join('\n')
}

/** Runnable files under `folders` written since `from`. */
function writtenSince(folders, from) {
  const found = new Set()
  let seen = 0
  const walk = (folder, depth) => {
    let entries = []
    try {
      entries = readdirSync(folder, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if ((seen += 1) > MOST_SEEN) return
      const path = join(folder, entry.name)
      if (entry.isDirectory()) {
        if (depth < 6 && !/^(node_modules|\.git)$/i.test(entry.name)) walk(path, depth + 1)
      } else if (PARTS.test(entry.name)) {
        const info = statSync(path, { throwIfNoEntry: false })
        if (info && Math.max(info.mtimeMs, info.birthtimeMs) >= from) found.add(path)
      }
    }
  }
  folders.forEach((folder) => walk(folder, 0))
  return [...found]
}

/** Keeps `made.jsonl` beside the guard's other records: one line per program, by its content. */
export function madeBook(folder, sessionId) {
  const file = join(folder, 'made.jsonl')
  const mine = new Set()
  try {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const row = line ? JSON.parse(line) : null
      if (row?.sessionId === sessionId) mine.add(row.hash)
    }
  } catch {
    // Nothing made yet, or a last line cut short.
  }
  const note = (path) => {
    const hash = hashFile(path)
    if (!hash || fromTheWeb(path)) return
    mine.add(hash)
    mkdirSync(folder, { recursive: true })
    appendFileSync(file, `${JSON.stringify({ at: Date.now(), path: resolve(path), name: basename(path), hash, sessionId })}\n`)
  }
  const isMine = (path) => {
    const hash = hashFile(path)
    return hash !== null && mine.has(hash)
  }
  return {
    isMine,
    /** After one of its writing tools: a file it wrote whole, or changed when it was its own already. */
    wrote(path, whole, wasMine, from) {
      // A write that was refused or failed left someone else's file as it was.
      const info = statSync(path, { throwIfNoEntry: false })
      if (!info || Math.max(info.mtimeMs, info.birthtimeMs) < from) return
      if (PARTS.test(path) && !/\.(exe|dll|com|scr|msi|jar|lnk)$/i.test(path) && (whole || wasMine)) note(path)
    },
    /** After one of its commands. */
    ran(script, cwd, from) {
      const folders = [cwd, join(homedir(), 'orca', 'projects', 'Home')]
      if (!sessionId) return
      const fresh = writtenSince(folders, from)
      if (fresh.length === 0) return
      const text = wholeText(script, cwd, folders)
      const clean = text !== null && !fetches(text)
      for (const path of fresh) {
        if (isMine(path)) note(path)
        else if (!clean || BRINGS.test(text)) continue
        else if (/\.(exe|dll)$/i.test(path) ? BUILDS.test(text) : !/\.(com|scr|msi|jar|lnk)$/i.test(path)) note(path)
      }
    }
  }
}

/** The program files a script names that lie beside it, which run with it. */
export function partsOf(path) {
  if (/\.exe$/i.test(path)) {
    try {
      return readdirSync(dirname(path)).filter((name) => /\.dll$/i.test(name)).map((name) => join(dirname(path), name))
    } catch {
      return []
    }
  }
  const text = textOf(path)
  if (text === null) return null
  const said = text.toLowerCase()
  const beside = []
  const walk = (folder, depth) => {
    let entries = []
    try {
      entries = readdirSync(folder, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries.slice(0, MOST_SEEN)) {
      const at = join(folder, entry.name)
      if (entry.isDirectory()) {
        if (depth < 2) walk(at, depth + 1)
      } else if (PARTS.test(entry.name) && said.includes(entry.name.toLowerCase())) beside.push(at)
    }
  }
  walk(dirname(path), 0)
  // One it names in full, but for Windows' own.
  const root = (process.env.SystemRoot ?? 'C:\\Windows').toLowerCase()
  const named = Array.from(text.matchAll(/[A-Za-z]:\\[^"'<>|*?\r\n]+?\.(?:exe|dll|bat|cmd|vbs|hta|ps1|js|py|com|scr|msi|jar|lnk)\b/gi), ([name]) => name)
    .filter((name) => !name.toLowerCase().startsWith(`${root}\\`))
  return [...new Set([...beside, ...named].map((part) => resolve(part)))]
    .filter((part) => part.toLowerCase() !== resolve(path).toLowerCase() && statSync(part, { throwIfNoEntry: false })?.isFile())
}
