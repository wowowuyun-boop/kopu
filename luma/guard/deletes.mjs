// Which files a delete command is about, worked out from its text without running it, so a Bot tidying up its own
// drafts asks nobody and a real delete is asked about by name. Anything it can't work out is left to the owner.
import { existsSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'

/** Part of a name only known once the command runs. */
const LATER = '\0'
export const REMOVES = new Set(['remove-item', 'ri', 'rm', 'del', 'erase', 'rd', 'rmdir', 'unlink'])
const LISTS = new Set(['get-childitem', 'gci', 'ls', 'dir', 'get-item', 'gi'])
const LEADS = /^(?:(?:(?:if|elseif|while|foreach|for|try|else|finally|do|return|then|sudo)\b|&|\.)\s*(?=[\s($&"'\w])|\(\s*(?:Test-Path|-not)\b.*\)\s*$)/i

const programOf = (word) => basename(String(word).replaceAll('\\', '/')).replace(/\.(exe|cmd|bat)$/i, '').toLowerCase()

/** Cuts at `;`, line ends, `|`, `&&` and braces that stand outside quotes and brackets. */
function piecesOf(script) {
  const pieces = []
  let text = ''
  let quote = ''
  let depth = 0
  let piped = false
  const end = (pipe) => {
    if (text.trim()) pieces.push({ text: text.trim(), piped })
    text = ''
    piped = pipe
  }
  for (let at = 0; at < script.length; at += 1) {
    const char = script[at]
    if (quote) {
      if (char === quote) quote = ''
      text += char
    } else if (char === '"' || char === "'") {
      quote = char
      text += char
    } else if (char === '`' && /\r?\n/.test(script.slice(at + 1, at + 3))) {
      at += script[at + 1] === '\r' ? 2 : 1
      text += ' '
    } else if (char === '(' || char === '[') {
      depth += 1
      text += char
    } else if (char === ')' || char === ']') {
      depth -= 1
      text += char
    } else if (depth > 0) {
      text += char
    } else if (char === '|' && script[at + 1] !== '|') {
      end(true)
    } else if (/[;\n\r{}|&]/.test(char) && !(char === '&' && !text.trim() && script[at + 1] !== '&')) {
      end(false)
    } else {
      text += char
    }
  }
  end(false)
  return pieces
}

/** The words of one command, brackets and quotes kept whole; a comma joins its neighbours. */
function wordsOf(text) {
  const words = []
  let word = ''
  let quote = ''
  let depth = 0
  for (const char of text.replace(/\s*,\s*/g, (comma, at) => (inQuotes(text, at) ? comma : ','))) {
    if (quote) {
      if (char === quote) quote = ''
    } else if (char === '"' || char === "'") quote = char
    else if (char === '(' || char === '[') depth += 1
    else if (char === ')' || char === ']') depth -= 1
    else if (/\s/.test(char) && depth === 0) {
      if (word) words.push(word)
      word = ''
      continue
    }
    word += char
  }
  return word ? [...words, word] : words
}
function inQuotes(text, end) {
  let quote = ''
  for (const char of text.slice(0, end)) {
    if (quote) {
      if (char === quote) quote = ''
    } else if (char === '"' || char === "'") quote = char
  }
  return quote !== ''
}

/** Splits at `mark` outside quotes and brackets. */
function splitAt(text, mark) {
  const parts = ['']
  let quote = ''
  let depth = 0
  for (const char of text) {
    if (quote) {
      if (char === quote) quote = ''
    } else if (char === '"' || char === "'") quote = char
    else if (char === '(' || char === '[') depth += 1
    else if (char === ')' || char === ']') depth -= 1
    else if (char === mark && depth === 0) {
      parts.push('')
      continue
    }
    parts[parts.length - 1] += char
  }
  return parts
}

const envOf = (name) => (/^te?mp$/i.test(name) ? tmpdir() : (process.env[name] ?? null))

/** What an expression comes to: its values, or null when that can't be told. */
function valuesOf(text, vars) {
  const list = splitAt(text.trim(), ',').map((part) => part.trim()).filter(Boolean)
  if (list.length === 0) return null
  if (list.length > 1) {
    const all = list.map((part) => valuesOf(part, vars))
    return all.includes(null) ? null : all.flat()
  }
  const one = list[0]
  const sum = splitAt(one, '+').map((part) => part.trim())
  if (sum.length > 1 && sum.every(Boolean)) {
    const all = sum.map((part) => valuesOf(part, vars))
    return all.some((part) => part?.length !== 1) ? null : [all.join('')]
  }
  if (/^'(?:[^']|'')*'$/.test(one)) return [one.slice(1, -1).replaceAll("''", "'")]
  if (/^"[^"]*"$/.test(one)) {
    let known = true
    const said = one.slice(1, -1).replace(/\$\((?:[^()]|\([^()]*\))*\)|\$env:(\w+)|\$\{?(\w+)\}?/gi, (_all, env, name) => {
      const value = env ? envOf(env) : name ? (vars.get(name.toLowerCase())?.length === 1 ? vars.get(name.toLowerCase())[0] : null) : LATER
      known &&= value !== null
      return value ?? ''
    })
    return known ? [said.replace(/`(.)/g, '$1')] : null
  }
  if (/^\$env:\w+$/i.test(one)) {
    const value = envOf(one.slice(5))
    return value === null ? null : [value]
  }
  const item = /^\$(\w+)(?:\.(?:FullName|PSPath|Path))?$/i.exec(one)
  if (item) return vars.get(item[1].toLowerCase()) ?? null
  const full = /^\[(?:System\.)?IO\.Path\]::GetFullPath\(([\s\S]*)\)$/i.exec(one)
  if (full) return valuesOf(full[1], vars)
  if (/^\[(?:System\.)?guid\]::NewGuid\(\)|^\(?\[(?:System\.)?guid\]::NewGuid\(\)|^\(?\s*Get-Random\b|^\(?\s*Get-Date\b|^\[(?:System\.)?IO\.Path\]::GetRandomFileName\(\)$/i.test(one)) return [LATER]
  if (/^\[(?:System\.)?IO\.Path\]::GetTempPath\(\)$/i.test(one)) return [tmpdir()]
  const combine = /^\[(?:System\.)?IO\.Path\]::Combine\(([\s\S]*)\)$/i.exec(one)
  if (combine) {
    const parts = splitAt(combine[1], ',').map((part) => valuesOf(part, vars))
    return parts.some((part) => part?.length !== 1) ? null : [join(...parts.flat())]
  }
  const same = /^\((?:Resolve-Path|Get-Item)\s+(?:-(?:Literal)?Path\s+)?([\s\S]+)\)\.(?:Path|FullName|ProviderPath)$/i.exec(one)
  if (same) return valuesOf(same[1], vars)
  if (/^(\$PWD(\.Path)?|\(Get-Location\)\.Path)$/i.test(one)) return ['.']
  const inner = /^@?\(([\s\S]*)\)$/.exec(one)
  if (inner) return valuesOf(inner[1], vars)
  // Listed, and only narrowed down afterwards: what is there now, and whatever may be by then.
  const [listing = '', ...narrowed] = splitAt(one, '|').map((part) => part.trim())
  if (narrowed.every((part) => /^(?:Where-Object|where|\?|Sort-Object|sort|Select-Object|select)(?=[\s{]|$)/i.test(part)) && LISTS.has(programOf(wordsOf(listing)[0] ?? ''))) {
    const found = listed(wordsOf(listing), vars, null)
    return found && [...found.children, join(found.folder, LATER)]
  }
  const words = wordsOf(one)
  if (words.length > 1) {
    if (programOf(words[0]) === 'split-path' && words.length === 3 && words.some((word) => /^-Parent$/i.test(word))) {
      const child = valuesOf(words.slice(1).find((word) => !/^-Parent$/i.test(word)) ?? '', vars)
      return child?.length === 1 && !child[0].includes(LATER) ? [dirname(child[0])] : null
    }
    if (programOf(words[0]) !== 'join-path') return null
    const parts = words.slice(1).filter((word) => !/^-(Path|ChildPath|AdditionalChildPath)$/i.test(word)).map((word) => valuesOf(word, vars))
    if (parts.length < 2 || parts.includes(null) || parts.slice(0, -1).some((part) => part.length !== 1)) return null
    const last = parts.pop()
    return last.map((end) => join(...parts.flat(), end))
  }
  return /[$`%()[\]@]/.test(one) ? null : [one]
}

/** What one listing of a single folder finds, by full path when `cwd` is known. */
function listed(words, vars, cwd) {
  const rest = words.slice(1)
  if (rest.some((word) => /^-Recurse$/i.test(word))) return null
  const filter = rest.findIndex((word) => /^-Filter$/i.test(word))
  const pattern = filter >= 0 ? valuesOf(rest[filter + 1] ?? '', vars)?.[0] : '*'
  const from = targetsIn(filter >= 0 ? rest.toSpliced(filter, 2) : rest, vars)
  const named = from && (from.length > 0 ? from : ['.'])
  if (named?.length !== 1 || !pattern || named[0].includes(LATER) || (cwd === null && !/^[A-Za-z]:[\\/]/.test(named[0]))) return null
  const path = cwd === null ? resolve(named[0]) : resolve(cwd, named[0])
  if (!/[*?]/.test(path)) return { folder: path, children: childrenOf(path, pattern) }
  return /[*?]/.test(dirname(path)) || pattern !== '*' ? null : { folder: dirname(path), children: childrenOf(dirname(path), basename(path)) }
}

const matcher = (pattern) => new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*').replaceAll('?', '.')}$`, 'i')
const childrenOf = (folder, pattern) => {
  try {
    return readdirSync(folder).filter((name) => matcher(pattern).test(name)).map((name) => join(folder, name))
  } catch {
    return []
  }
}

/** Values as full paths, a pattern in the last part as the files it fits now. `later`: only under this folder. */
function placesOf(values, cwd) {
  const places = []
  for (const value of values) {
    // As Git Bash writes a path; read here as if it lay on this drive.
    if (/^\/(?:mnt\/)?[a-z]\//i.test(value) || value.startsWith('~')) return null
    const cut = value.search(new RegExp(LATER))
    if (cut >= 0) {
      if (/\.\.([\\/]|$)/.test(value)) return null
      places.push({ later: resolve(cwd, value.slice(0, cut).replace(/[^\\/]*$/, '') || '.') })
      continue
    }
    const path = resolve(cwd, value)
    if (!/[*?]/.test(value)) places.push({ path })
    else if (/[*?]/.test(dirname(path))) return null
    else places.push(...childrenOf(dirname(path), basename(path)).map((found) => ({ path: found })), { folder: dirname(path) })
  }
  return places
}

function targetsIn(words, vars) {
  const values = []
  for (let at = 0; at < words.length; at += 1) {
    const word = words[at]
    if (/^-(Path|LiteralPath)$/i.test(word)) continue
    if (/^-(ErrorAction|ErrorVariable|WarningAction|ea)$/i.test(word)) at += 1
    else if (/^-(Filter|Include|Exclude|Stream|Credential)/i.test(word)) return null
    else if (/^(-[\w:$]+|\/[a-z]|\d?>.*|\$null)$/i.test(word)) continue
    else {
      const found = valuesOf(word, vars)
      if (!found) return null
      values.push(...found)
    }
  }
  return values
}

/** What `script` deletes: full paths, `later` folders for names made up on the way, and folders a pattern is
 *  taken in, with how many delete commands they come from; null when any of them can't be worked out. */
export function deletedPlaces(script, cwd) {
  const here = script.replace(/@(['"])\r?\n[\s\S]*?\r?\n\1@/g, (text) => (/\b(remove-item|ri|rm|del|erase|rd|rmdir|unlink)\b/i.test(text) ? '$unclear | Remove-Item' : "''"))
    .replace(/\[(?:System\.)?IO\.(?:File|Directory)\]::Delete\(/gi, 'Remove-Item (')
  const vars = new Map()
  const places = []
  let count = 0
  let at = cwd
  let before = null
  /** What `$_` stands for inside a block. */
  let each = null
  for (const { text, piped } of piecesOf(here)) {
    const loop = /^foreach\s*\(\s*\$(\w+)\s+in\s+([\s\S]+)\)\s*$/i.exec(text)
    if (loop) {
      const values = valuesOf(loop[2], vars)
      if (values) vars.set(loop[1].toLowerCase(), values)
      else vars.delete(loop[1].toLowerCase())
      before = null
      continue
    }
    const set = /^(?:\[[\w.[\]]+\]\s*)?\$(\w+)\s*(\+?=)(?!=)\s*([\s\S]+)$/.exec(text)
    if (set) {
      const values = set[2] === '=' ? valuesOf(set[3], vars) : null
      if (values) vars.set(set[1].toLowerCase(), values)
      else vars.delete(set[1].toLowerCase())
      before = null
      if (!/\b(remove-item|ri|rm|del|erase|rd|rmdir)\b/i.test(set[3])) continue
      return null
    }
    let command = text
    for (let left = command.replace(LEADS, '').trim(); left !== command; left = command.replace(LEADS, '').trim()) command = left
    const [first = '', ...rest] = wordsOf(command)
    const program = programOf(first.replace(/^["']|["']$/g, ''))
    if (/^(cd|chdir|set-location|sl|push-location|pushd)$/.test(program)) {
      const to = targetsIn(rest, vars)
      if (to?.length === 1 && !to[0].includes(LATER)) at = resolve(at, to[0])
      else if (rest.length > 0) at = null
    }
    if (REMOVES.has(program)) {
      count += 1
      if (at === null) return null
      const named = rest.filter((word) => !/^-(?!ErrorAction$|ea$)\w+$/i.test(word)).join(' ')
      if (/^\$_(?:\.(?:FullName|PSPath))?(?: -(?:ErrorAction|ea) \w+)?$/i.test(named)) {
        if (!each) return null
        places.push(...each)
        continue
      }
      const values = targetsIn(rest, vars)
      if (!values) return null
      if (values.length > 0) {
        const found = placesOf(values, at)
        if (!found) return null
        places.push(...found)
      } else if (piped && before) places.push(...before)
      else return null
      continue
    }
    if (piped && before && /^(where-object|where|\?|sort-object|sort|select-object|select)$/.test(program)) continue
    if (piped && /^(foreach-object|foreach|%)$/.test(program)) {
      each = before
      before = null
      continue
    }
    // The test inside a `Where-Object`.
    if (!piped && before && /^\$_\b/.test(command)) continue
    before = null
    if (at !== null && LISTS.has(program)) {
      if (/^(get-item|gi)$/.test(program)) {
        const named = targetsIn(rest, vars)
        before = named && placesOf(named, at)
      } else {
        const found = listed([program, ...rest], vars, at)
        before = found && [...found.children.map((path) => ({ path })), { folder: found.folder }]
      }
    } else if (piped === false && /^\$\w+$/.test(command)) {
      const values = valuesOf(command, vars)
      before = values && at !== null ? placesOf(values, at) : null
    }
  }
  return { places, count }
}

/** Nothing to lose yet, under a folder that is there: what the command itself is about to make. */
function notThere(path) {
  if (existsSync(path)) return false
  let folder = dirname(path)
  while (!existsSync(folder) && dirname(folder) !== folder) folder = dirname(folder)
  return dirname(folder) !== folder
}

/** Whether every delete is of something `mine` says yes to: a full path, or the folder names not known yet are in. */
export function deletesOnly(places, mine, scratch) {
  // An empty listing says nothing of what will be there: only where nothing is the owner's does it pass.
  return places.length > 0 && places.every(({ path, later, folder }) =>
    path ? scratch(path) || notThere(path) || mine(path) : scratch(join(later ?? folder, 'x')) || (!later && places.some((other) => other.path && dirname(other.path) === folder)))
}
