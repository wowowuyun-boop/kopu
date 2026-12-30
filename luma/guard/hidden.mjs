// What a command starts by way of something else: one program calling another, or a command held in quotes. Read as
// text and never run; `guard-core.mjs` judges what is found here. What a script file holds is not looked through.
import { basename } from 'node:path'

export const programOf = (token) =>
  basename(String(token).replace(/[`^](?=\w)/g, '').replaceAll('\\', '/')).replace(/\.(exe|cmd|bat|ps1)$/i, '').toLowerCase()

/** A word put back into a command line as one word. */
const quoted = (word) => (/[\s;|&(){}]/.test(word) ? (word.includes('"') ? `'${word}'` : `"${word}"`) : word)

// ——— Commands inside commands ———

/** Programs that only start the one named after their own options. */
const CARRIERS = new Set(['xargs', 'env', 'nohup', 'time', 'timeout', 'nice', 'winpty', 'busybox', 'stdbuf', 'command', 'builtin', 'doas', 'watch', 'npx', 'pnpx', 'bunx', 'uvx'])
const PACKAGE_RUNNERS = new Set(['npm', 'pnpm', 'yarn', 'bun'])
const withoutOptions = (args) => {
  const at = args.findIndex((arg) => !/^-/.test(arg) && !/^\d+[smh]?$/.test(arg) && !/^\w+=/.test(arg))
  return at < 0 ? [] : args.slice(at)
}

/** The command lines `program` would start with these words. */
export function startedBy(program, args) {
  if (CARRIERS.has(program)) {
    const rest = withoutOptions(args)
    return rest.length > 0 ? [rest.map(quoted).join(' ')] : []
  }
  if (['start-process', 'saps', 'start'].includes(program)) {
    const words = []
    for (let at = 0; at < args.length; at += 1) {
      if (/^-(WindowStyle|WorkingDirectory|Verb|Redirect\w+|Credential)$/i.test(args[at])) at += 1
      else if (!/^-(FilePath|ArgumentList|Args|Wait|NoNewWindow|PassThru|LoadUserProfile|UseNewEnvironment)$/i.test(args[at])) words.push(args[at])
    }
    // Its list of arguments becomes one line again.
    return words.length > 0 ? [words.filter((word) => word !== ',').join(' ')] : []
  }
  if (program === 'eval') return [args.join(' ')]
  if (program === 'iex' || program === 'invoke-expression') {
    const rest = args.filter((arg) => !/^-Command$/i.test(arg)).join(' ')
    return rest && !/[$(]/.test(rest) ? [rest] : []
  }
  if (program === 'find' || program === 'fd') {
    const at = args.findIndex((arg) => /^(-exec|-execdir|-ok|-okdir|-x|-X|--exec|--exec-batch)$/.test(arg))
    return at < 0 ? [] : [args.slice(at + 1).map(quoted).join(' ')]
  }
  if (program === 'forfiles') {
    const at = args.findIndex((arg) => /^\/c$/i.test(arg))
    return at < 0 || !args[at + 1] ? [] : [args[at + 1]]
  }
  if (program === 'wmic' && /\bprocess\b.*\bcall\b.*\bcreate\b/i.test(args.join(' '))) return [args.at(-1)]
  if (['set-alias', 'new-alias', 'sal', 'nal', 'doskey', 'alias'].includes(program)) {
    return [args.filter((arg) => !/^-/.test(arg)).at(-1)?.replace(/^\w+=/, '') ?? '']
  }
  if (PACKAGE_RUNNERS.has(program)) {
    const words = args.filter((arg) => !/^-/.test(arg))
    if (/^(exec|dlx|x)$/.test(words[0] ?? '')) return [words.slice(1).map(quoted).join(' ')]
  }
  return []
}

/** `$( … )` inside double quotes, and what Bash runs between backticks: both are carried out though they stand in a text. */
export function heldInQuotes(script) {
  const found = []
  let quote = ''
  for (let at = 0; at < script.length; at += 1) {
    const char = script[at]
    if (quote === "'") {
      if (char === "'") quote = ''
    } else if (char === '"') {
      quote = quote ? '' : '"'
    } else if (!quote && char === "'") {
      quote = "'"
    } else if (quote && char === '$' && script[at + 1] === '(') {
      let depth = 0
      let end = at + 1
      for (; end < script.length; end += 1) {
        if (script[end] === '(') depth += 1
        else if (script[end] === ')' && (depth -= 1) === 0) break
      }
      found.push(script.slice(at + 2, end))
      at = end
    }
  }
  return [...found, ...Array.from(script.matchAll(/`([a-z][^`\n]*\s[^`\n]+)`/g), ([, inner]) => inner)]
}

/** What `& $x` or `& (…)` would start: its name where the script says it, else null. */
export function calledName(script, expression) {
  const name = /^\$(\w+)$/.exec(expression)?.[1]
  const said = name ? [...script.matchAll(new RegExp(`\\$${name}\\s*=(?!=)\\s*([^\\n;]+)`, 'gi'))].at(-1)?.[1] : expression
  if (!said) return null
  const words = [...said.matchAll(/'([^']+)'|"([^"$]+)"|([\w.-]+)/g)].map(([, one, two, bare]) => one ?? two ?? bare)
  // `(Get-Command git).Source`, `Join-Path $bin 'node.exe'`: the program is the last thing named.
  return words.filter((word) => !/^(Source|Path|Definition|FullName|ErrorAction|SilentlyContinue|-?\w*Action)$/i.test(word)).at(-1) ?? null
}
