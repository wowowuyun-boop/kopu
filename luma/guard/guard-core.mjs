// Luma's checks around an agent's tool calls: keep a copy of a file before it changes, and find the
// commands that delete, publish or spend. Plain functions, so tests run the code the agent runs.
import { createHash, randomUUID } from 'node:crypto'
import { appendFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deletedPlaces, deletesOnly, REMOVES } from './deletes.mjs'
import { calledName, heldInQuotes, programOf, startedBy } from './hidden.mjs'

export const MAX_COPY_BYTES = 100 * 1024 * 1024
const MAX_FOLDER_FILES = 2_000

export const hashOf = (path) => {
  try {
    return createHash('sha256').update(readFileSync(path)).digest('hex')
  } catch {
    return null
  }
}

const stat = (path) => {
  try {
    return statSync(path)
  } catch {
    return null
  }
}

/** Keeps the file as it is now; what the change will do to it is `change`. Never throws for a missing file. */
export function saveCopy(folder, path, change, owner = {}) {
  const info = stat(path)
  const row = { id: randomUUID().slice(0, 8), at: Date.now(), path, change: info ? change : 'create', blob: null, ...owner }
  if (info?.isFile()) {
    if (info.size > MAX_COPY_BYTES) {
      row.reason = 'too-large'
    } else {
      const bytes = readFileSync(path)
      row.blob = createHash('sha256').update(bytes).digest('hex')
      const blob = join(folder, 'blobs', row.blob)
      if (!existsSync(blob)) {
        mkdirSync(dirname(blob), { recursive: true })
        writeFileSync(`${blob}.${row.id}.tmp`, bytes)
        renameSync(`${blob}.${row.id}.tmp`, blob)
      }
    }
  }
  mkdirSync(folder, { recursive: true })
  // One append per row: several agents write this file at once.
  appendFileSync(join(folder, 'index.jsonl'), `${JSON.stringify(row)}\n`)
  return row
}

/** Every file under `path`, or null when there are too many to keep. */
export function filesUnder(path) {
  const found = []
  const walk = (folder) => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const at = join(folder, entry.name)
      if (entry.isDirectory()) {
        walk(at)
      } else if (entry.isFile()) {
        found.push(at)
      }
      if (found.length > MAX_FOLDER_FILES) throw new Error('too many')
    }
  }
  try {
    walk(path)
    return found
  } catch {
    return null
  }
}

const unquote = (token) => token.replace(/^(['"])([\s\S]*)\1$/, '$2')
export const tokensOf = (text) => (text.match(/"[^"]*"|'[^']*'|[^\s"']+/g) ?? []).map(unquote)

/** Runs of a command line that each start a program; quotes keep their separators. */
export function commandsOf(script) {
  const parts = []
  let part = ''
  let quote = ''
  for (const char of script) {
    if (quote) {
      if (char === quote) quote = ''
    } else if (char === '"' || char === "'") {
      quote = char
    } else if (/[;|&\n\r(){}]/.test(char)) {
      parts.push(part)
      part = ''
      continue
    }
    part += char
  }
  return [...parts, part].map((text) => text.trim()).filter(Boolean)
}

const DELETE_PROGRAMS = new Set(['remove-item', 'ri', 'rm', 'del', 'erase', 'rd', 'rmdir', 'unlink', 'shred', 'clear-recyclebin', 'clear-content', 'clc', 'format', 'format-volume', 'diskpart', 'remove-itemproperty'])
const SHELL_PROGRAMS = new Set(['powershell', 'pwsh', 'cmd', 'bash', 'sh', 'wsl'])
/** Code that stands in the command itself: `python -c "…"`, `node -e "…"`. */
const INLINE_CODE = /(?:^|[\s;|&"'\\/])(?:python[\d.]*|pythonw|py|node|deno|bun|ruby|perl|php)(?:\.exe)?["']?\s+(?:[^\n;|&]*?\s)?(?:-c|-e|-r|--eval|eval|-p|--print)\s/i
const DELETE_CODE = /\b(?:rmSync|rmdirSync|unlinkSync|rmtree|send2trash|removedirs|os\.(?:remove|rmdir|unlink)|fs\w*\.(?:rm|rmdir|unlink|remove)|promises\.(?:rm|rmdir|unlink))\s*\(|\.(?:unlink|rmdir)\(|(?:execute|query)\w*\s*\(\s*["'`]+\s*(?:DROP|DELETE|TRUNCATE)\b/i
const PUBLISH_CODE = /\b(requests|httpx|axios|session|client|https?|got|ky|superagent|needle|aiohttp)\.(post|put|patch|delete)\s*\(|method\s*[:=]\s*['"]?(POST|PUT|PATCH|DELETE)\b|\.request\s*\(\s*['"](POST|PUT|PATCH|DELETE)\b|\burlopen\s*\([^\n]*\bdata\s*=|\bsmtplib\b|\bnodemailer\b|Send-MailMessage/i
/** .NET's own ways of sending, which any PowerShell line may use. */
const SEND_CALL = /\.Upload(File|String|Data|Values)(Async|TaskAsync)?\s*\(|\.(Post|Put|Patch|Delete)\w*Async\s*\(|Send-MailMessage/i
const PAY_WORDS = /\b(checkout|purchase|payments?|subscribe|recharge|top-?up|place_?order|create_?order)\b|充值|付款|支付|下单|购买/i
const LOOPBACK = /https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?=[:/\s'"]|$)/i

/** Only this computer is spoken to. */
const staysHere = (text) => LOOPBACK.test(text) && !(text.match(/https?:\/\/[^\s"'<>)\x60]+/gi) ?? []).some((url) => !LOOPBACK.test(url))

/** What is asked of git, past the options that come before it: `git -C D:\x push` pushes too. */
function gitWords(args) {
  const rest = [...args]
  while (rest[0]?.startsWith('-')) {
    if (/^(-C|-c|--git-dir|--work-tree|--namespace|--config-env)$/.test(rest.shift())) rest.shift()
  }
  return rest
}

/** Folders a build makes anew each time. */
const BUILT = /^(\.\/)?(dist|build|out|coverage|node_modules|\.cache|\.next|\.vite|tmp|temp)([\\/].*)?$/i

function deletes(program, args, text) {
  if (DELETE_PROGRAMS.has(program)) return true
  if (program === 'rimraf' || program === 'del-cli' || program === 'trash') return !args.filter((arg) => !/^-/.test(arg)).every((arg) => BUILT.test(arg))
  if (program === 'find' || program === 'fd') return args.includes('-delete')
  if (program === 'foreach-object' || program === '%') return args.some((arg) => /^delete$/i.test(arg))
  if (program === 'git') {
    const [verb, ...rest] = gitWords(args)
    return (
      (verb === 'rm' && !rest.includes('--cached')) || (verb === 'worktree' && rest[0] === 'remove') || (verb === 'switch' && /\s(-f|--force|--discard-changes)\b/.test(text)) ||
      (verb === 'checkout' && /\s(-f|--force)\b/.test(text)) || (verb === 'tag' && /\s(-d|--delete)\b/.test(text)) ||
      verb === 'clean' || (verb === 'reset' && args.includes('--hard')) || (verb === 'branch' && /\s-D\b/.test(text)) ||
      (verb === 'checkout' && args.includes('--')) || verb === 'restore' || (verb === 'stash' && /\b(drop|clear)\b/.test(text))
    )
  }
  return program === 'robocopy' && /\/(MIR|PURGE|MOVE|MOV)\b/i.test(text)
}

const SYSTEM_PROGRAMS = new Set(['icacls', 'cacls', 'takeown', 'set-acl', 'schtasks', 'register-scheduledtask', 'new-service', 'set-service', 'sc', 'netsh', 'bcdedit', 'setx', 'regedit', 'reg', 'set-executionpolicy', 'set-mppreference', 'add-mppreference', 'new-netfirewallrule', 'set-netfirewallprofile', 'runas', 'gsudo', 'msiexec', 'shutdown', 'restart-computer', 'stop-computer', 'stop-service', 'restart-service', 'remove-service', 'suspend-service', 'dism', 'enable-windowsoptionalfeature', 'disable-windowsoptionalfeature', 'uninstall-package', 'logoff', 'vssadmin', 'wevtutil'])
const INSTALLERS = new Set(['winget', 'choco', 'scoop'])
const SYSTEM_CODE = /\.SetAccessControl\(|SetEnvironmentVariable\([^)]*(Machine|User)|-Verb\s+['"]?RunAs\b/i
/** Changes to who may do what, or to Windows itself; looking at them is nothing. */
function changesSystem(program, args, text) {
  if (SYSTEM_CODE.test(text)) return true
  if (/^(set|new|remove)-item(property)?$/.test(program) || ['sp', 'ni', 'si'].includes(program)) return /\b(HKLM|HKCU|HKCR|HKEY_\w+|Registry::)/i.test(text)
  const rest = args.join(' ')
  if (INSTALLERS.has(program)) return /^(install|uninstall|upgrade|remove|import|add|update)\b/i.test(rest)
  if (program === 'net' || program === 'net1') return /^(user|localgroup|start|stop|share|accounts)\s+\S/i.test(rest)
  if (!SYSTEM_PROGRAMS.has(program)) return false
  if (program === 'wevtutil' || program === 'vssadmin') return /\b(cl|clear-log|delete)\b/i.test(rest)
  // For this one window only, gone when it closes.
  if (program === 'set-executionpolicy') return !/-Scope\s+['"]?Process\b/i.test(rest)
  if (/^i?cacls$/.test(program)) return /\/(grant|deny|remove|reset|setowner|inheritance|setintegritylevel|[gerpd]\b)/i.test(rest)
  if (program === 'reg') return !/^(query|export|compare)\b/i.test(rest)
  if (program === 'schtasks') return !/\/query\b/i.test(rest) && rest !== ''
  if (program === 'sc') return /^(create|config|delete|stop|start|failure|sdset)\b/i.test(rest)
  if (program === 'netsh') return /\b(add|set|delete|reset|import)\b/i.test(rest)
  return true
}

const CLOUD_PUBLISH = { gh: /^(pr|issue|release|gist|repo|workflow|api|secret)$/, npm: /^(publish|unpublish|deprecate)$/, pnpm: /^publish$/, yarn: /^(publish|npm)$/, docker: /^push$/, twine: /^upload$/, cargo: /^publish$/, vercel: /./, netlify: /^deploy$/, wrangler: /^(deploy|publish)$/, surge: /./, firebase: /^deploy$/ }
const ORCA_SENDS = /^(artifacts share|bot (post|reply)|(slack|lark|telegram) (post|edit|delete|attach|canvas)|gmail (send|draft)|calendar (create|update|delete|respond)|drive (upload|share|move)|docs (create|append|replace|comment)|sheets (create|write|append|upsert)|linear (comment|status|assignee|label))\b/

function publishes(program, args, text) {
  const verb = args.find((arg) => !arg.startsWith('-')) ?? ''
  if (program === 'git') {
    const [asked, next] = gitWords(args)
    return asked === 'push' || asked === 'send-email' || (/^(subtree|lfs|svn|p4)$/.test(asked ?? '') && /^(push|dcommit|submit)$/.test(next ?? ''))
  }
  if (program === 'gh' && /^(view|list|status|diff|checks|clone|download)$/.test(args.filter((arg) => !arg.startsWith('-'))[1] ?? '')) return false
  if (program === 'gh' && verb === 'api') return /(-X|--method)[\s=]*(POST|PUT|PATCH|DELETE)|\s(-f|-F|--field|--input)\b/i.test(text)
  if (CLOUD_PUBLISH[program]?.test(verb || '-')) return true
  if (program === 'orca') return ORCA_SENDS.test(args.join(' '))
  if (['scp', 'sftp', 'ftp', 'rsync', 'rclone'].includes(program)) return true
  if (staysHere(text)) return false
  if (program === 'curl' || program === 'wget') {
    return /(^|\s)(-[a-zA-Z]*X\s*|--(request|method)[\s=]+)['"]?(POST|PUT|PATCH|DELETE)|(^|\s)(-[sSfkLivgGN]*[dFT]|--data\S*|--form\S*|--json|--upload-file|--(post|body)-\w+)/.test(text)
  }
  return ['invoke-webrequest', 'iwr', 'invoke-restmethod', 'irm'].includes(program) && /-Method[\s:]+['"]?(Post|Put|Patch|Delete)|-InFile\b|-Form\b|-Body\b/i.test(text)
}

/** What a command deletes, by name; the names in the delete itself when it can't be worked out in full. */
function deleteWords(script, cwd, found, spared) {
  const named = found
    ? found.places.flatMap(({ path }) => (path && existsSync(path) && !spared(path) ? [path] : []))
    : commandsOf(script).filter((text) => REMOVES.has(programOf(tokensOf(text)[0] ?? ''))).flatMap((text) => pathsNamed(text, cwd))
  return namedWords(named.map((path) => basename(path)))
}
function namedWords(all) {
  const names = [...new Set(all)]
  return names.length > 0
    ? `要删除「${names.slice(0, 3).join('」「')}」${names.length > 3 ? `等 ${names.length} 项` : ''}`
    : '要删除一些文件'
}

export function inside(folder, path) {
  const from = relative(folder, path)
  return from === '' ? false : !from.startsWith('..') && !isAbsolute(from)
}

/** What Orca's own command line reaches past an agent's tools: open terminals, other programs' windows, agents that
 *  nobody checks, and what the Bots themselves are made of. */
function riskOfOrca(args, inner) {
  const [group = '', verb = '', what = ''] = args.filter((arg) => !/^-/.test(arg))
  const option = (name) => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? (args.includes(`--${name}`) ? (args[args.indexOf(`--${name}`) + 1] ?? '') : undefined)
  // Typed a piece at a time, no single piece says what will run.
  if ((group === 'terminal' && verb === 'send') || (group === 'orchestration' && verb === 'worker-start' && option('terminal') !== undefined)) return { kind: 'unknown', text: '要往开着的终端里打字' }
  if (group === 'terminal' && option('command')) return inner(option('command'))
  if (group === 'computer' && !/^(capabilities|list-apps|list-windows|permissions)$/.test(verb)) return { kind: 'system', text: '要操作你电脑上开着的软件' }
  if ((group === 'agent' && verb === 'launch' && option('surface') !== 'chat') || (group === 'worktree' && verb === 'create' && option('surface') === 'terminal')) return { kind: 'unknown', text: '要另开一个不受检查的帮手' }
  if (group === 'worktree' && verb === 'rm') return { kind: 'delete', text: '要删除一个工作文件夹' }
  if ((group === 'agent' && verb === 'hooks' && /^(on|off)$/.test(what)) || (group === 'account' && verb !== 'list') || (group === 'plugin' && /^(install|update|enable|disable|uninstall|dev|system)$/.test(verb)) || (group === 'bot' && verb === 'tools' && /^(add|rm)$/.test(what))) return { kind: 'system', text: '要改 Kopu 自己的设置' }
  return option('precheck') ? inner(option('precheck')) : null
}

/** Commands inside commands inside commands: past this nobody follows. */
const MAX_DEPTH = 8
/** Words before the program itself: how it is called, a test, or where its answer goes. */
export const LEAD = /^(?:@|(?:&|\.|call|sudo|exec|do|then|else|elif|!)\s+|if\s+(?:\/i\s+)?(?:not\s+)?(?:exist\s+(?:"[^"]*"|\S+)|errorlevel\s+\d+|\S+==\S+)\s+|(?:\[[\w.[\]]+\]\s*)?\$[\w:]+\s*\+?=\s*(?=[A-Za-z&.])|[A-Za-z_]\w*=\S*\s+(?=[A-Za-z]))+/i

/** What a shell command does that the owner must agree to first: null, or its kind and a plain reason. `mine`:
 *  whether the agent itself made a file or folder just now, so it may clear it away again. The command
 *  itself is read, and what it starts in the same words; what stands in a script file or in code is the agent's own to judge. */
export function riskOfCommand(script, { cwd = process.cwd(), scratch = [tmpdir()], mine = () => false, depth = 0 } = {}) {
  if (depth > MAX_DEPTH) return null
  let here = cwd
  let removes = 0
  let firstRisk = null
  let sends = null
  const inner = (text, at = here) => (text?.trim() && text !== script ? riskOfCommand(text, { cwd: at, scratch, mine, depth: depth + 1 }) : null)
  /** Spending stops at once so a delete or publish earlier on the line never hides it; everything else keeps its order. */
  const stops = (risk) => {
    if (!risk) return false
    if (risk.kind === 'pay') return true
    if (risk.kind === 'publish') sends ??= risk
    else firstRisk ??= risk
    return false
  }
  for (const text of heldInQuotes(script)) {
    const risk = inner(text)
    if (stops(risk)) return risk
  }
  // `& (Get-Command x) …`
  for (const [, called, rest] of script.matchAll(/(?:^|[\s;|({])(?:&\s*|\.\s+)\(((?:[^()]|\([^()]*\))*)\)([^\n;|]*)/g)) {
    const name = calledName(script, called)
    const risk = inner(name && `${/\s/.test(name) ? `"${name}"` : name} ${rest}`)
    if (stops(risk)) return risk
  }
  for (const text of commandsOf(script)) {
    const lead = LEAD.exec(text)?.[0] ?? ''
    let [first = '', ...args] = tokensOf(text.slice(lead.length))
    if (/^\$(env:)?\w+$/i.test(first) && new RegExp(`[&.]\\s*\\${first}(?![\\w.])`).test(script)) {
      const kept = /^\$env:(\w+)$/i.exec(first)?.[1]
      const name = kept ? (/^ORCA_CLI_COMMAND$/i.test(kept) ? 'orca' : process.env[kept]) : calledName(script, first)
      if (!name) continue
      first = name
    }
    const program = programOf(first)
    if (/^(cd|chdir|set-location|sl|push-location|pushd)$/.test(program)) {
      const to = args.find((arg) => !/^-|^\/d$/i.test(arg))
      if (to && !/[$%*?<>|]/.test(to)) here = resolve(here, to)
    }
    if (SHELL_PROGRAMS.has(program)) {
      const risk = inner(args.filter((arg) => !/^[-/]\w+$/.test(arg)).join(' '))
      if (stops(risk)) return risk
    }
    for (const line of startedBy(program, args)) {
      const risk = inner(line)
      if (stops(risk)) return risk
    }
    const reached = /^orca(-\w+)?$/.test(program) ? riskOfOrca(args, inner) : null
    if (stops(reached)) return reached
    if (changesSystem(program, args, text)) {
      firstRisk ??= { kind: 'system', text: '要改这台电脑的权限或系统设置' }
      continue
    }
    if (REMOVES.has(program)) {
      removes += 1
    } else if (deletes(program, args, text)) {
      firstRisk ??= { kind: 'delete', text: '要删除或丢掉已有内容' }
    }
    if (publishes(program, args, text)) {
      if (PAY_WORDS.test(text)) return { kind: 'pay', text: '可能要花钱' }
      sends ??= { kind: 'publish', text: '要把内容发到外面' }
    }
  }
  removes += script.match(/\[(?:System\.)?IO\.(?:File|Directory)\]::Delete\(/gi)?.length ?? 0
  if (removes > 0) {
    const found = deletedPlaces(script, cwd)
    const inScratch = (path) => scratch.some((folder) => inside(folder, path))
    // One it did not see is one it can't vouch for.
    const whole = found?.count === removes ? found : null
    if (!whole || !deletesOnly(whole.places, mine, inScratch)) {
      firstRisk ??= { kind: 'delete', text: deleteWords(script, cwd, whole, (path) => inScratch(path) || mine(path)) }
    }
  }
  if (/(?<!\bIO\.(?:File|Directory))\]::Delete\w*\(|\.Delete\(\)/i.test(script)) firstRisk ??= { kind: 'delete', text: '要删除或丢掉已有内容' }
  const inline = INLINE_CODE.test(script)
  if (inline && DELETE_CODE.test(script)) firstRisk ??= { kind: 'delete', text: '要删除或丢掉已有内容' }
  if ((SEND_CALL.test(script) || (inline && PUBLISH_CODE.test(script))) && !staysHere(script)) {
    if (PAY_WORDS.test(script)) return { kind: 'pay', text: '可能要花钱' }
    sends ??= { kind: 'publish', text: '要把内容发到外面' }
  }
  return firstRisk ?? sends
}

const MCP_PREFIX = /^mcp(?:__|[_.:/-])/i
const COMPOSIO_TOOL_PREFIX = /^composio[_.:/-]/i
const MCP_WRAPPER_TOOL = /^(?:call_mcp_tool|mcp_tool|use_mcp_tool|mcp_call_tool)$/i
const MCP_RESOURCE_READ_TOOL = /^(?:mcp[_.:/-])?(?:list_resources|read_resource|list_resource_templates)$/i

const PAY_TOOL = /(^|_)(pay|payments?|purchase|checkout|subscribe|subscription|recharge|top_?up|order|orders|billing|charge|refund)(_|$)/i
const DELETE_TOOL_VERBS = new Set([
  'delete', 'del', 'remove', 'rm', 'trash', 'destroy', 'drop', 'purge', 'erase', 'wipe', 'empty', 'truncate', 'revoke', 'kick', 'ban', 'expel', 'unpublish'
])
const SEND_TOOL_VERBS = new Set([
  'send', 'publish', 'post', 'deploy', 'upload', 'share', 'merge', 'submit', 'broadcast', 'notify', 'push', 'release', 'dispatch', 'emit', 'forward', 'dm', 'tweet'
])
const INVITE_TOOL_VERBS = new Set(['invite', 'grant', 'transfer'])
const COMMENT_TOOL_VERBS = new Set(['comment', 'reply', 'react'])
const WRITE_TOOL_VERBS = new Set([
  'create', 'add', 'new', 'make', 'insert', 'append', 'prepend', 'write', 'update', 'edit', 'modify', 'patch', 'put',
  'set', 'save', 'replace', 'move', 'rename', 'copy', 'duplicate', 'clone', 'fork', 'archive', 'unarchive', 'restore',
  'close', 'reopen', 'lock', 'unlock', 'pin', 'unpin', 'star', 'unstar', 'watch', 'unwatch', 'follow', 'unfollow',
  'assign', 'unassign', 'label', 'unlabel', 'tag', 'untag', 'resolve', 'complete', 'toggle', 'enable', 'disable',
  'mark', 'sync', 'import', 'approve', 'dismiss', 'cancel', 'trigger', 'rerun', 'run', 'exec', 'execute', 'start',
  'stop', 'restart', 'join', 'leave', 'unshare', 'unlink', 'clear', 'apply', 'change', 'reset', 'upsert', 'overwrite', 'accept',
  'reject', 'schedule', 'generate', 'empty', 'convert', 'increment', 'truncate', 'attach', 'detach', 'link', 'book', 'register'
])
/** Words that can only mean looking. `status`, `log` or `check` are also things to be changed, so they do not count. */
const READ_TOOL_VERBS = new Set([
  'read', 'get', 'list', 'search', 'find', 'fetch', 'query', 'view', 'show', 'describe', 'inspect', 'lookup', 'retrieve', 'whoami'
])

/** Things looked at that are also verbs. After a reading verb they name the thing: `get_label`, `list_releases`. */
const LOOKED_AT = new Set([
  'label', 'tag', 'release', 'star', 'fork', 'watch', 'comment', 'post', 'draft', 'copy', 'link', 'book', 'import',
  'schedule', 'run', 'share', 'order', 'orders', 'subscription', 'billing', 'charge', 'refund', 'payment', 'payments', 'checkout', 'invite'
])
/** Joins a second action on: `fetch_and_apply`, `get_or_create`. */
const JOINERS = new Set(['and', 'or', 'then', 'with'])
/** `get_latest_release`, `issue_read`: only looks, whatever the thing looked at is called. */
function onlyLooks(tokens, known) {
  // A known service's own way of naming a look: `EVENTS_LIST`, `DOWNLOAD_FILE`.
  if (known && /^(?:(?:events?|files?|messages?|calendars?|calendar_list|threads?|labels?|channels?|folders?)_(?:list|get|search|find)|download_(?:a_)?file)$/.test(tokens.join('_'))) return true
  const first = READ_TOOL_VERBS.has(tokens[0])
  if (!first && !/^(?:issue|pull_request|custom_properties|repository_ruleset)_read$/.test(tokens.join('_'))) return false
  if (tokens.some((token) => JOINERS.has(token))) return false
  return tokens.slice(1).every(
    (token) => LOOKED_AT.has(token) || !(DELETE_TOOL_VERBS.has(token) || INVITE_TOOL_VERBS.has(token) || SEND_TOOL_VERBS.has(token) ||
      COMMENT_TOOL_VERBS.has(token) || WRITE_TOOL_VERBS.has(token) || PAY_TOOL.test(token))
  )
}

/** Known services that put their own name before the verb (e.g. `notion-search`, `GMAIL_FETCH_EMAILS`).
 *  Any other first word may be a verb we do not know, so it is never skipped. */
const SERVICE_DISPLAY = {
  notion: 'Notion',
  feishu: '飞书',
  lark: '飞书',
  github: 'GitHub',
  gmail: 'Gmail',
  googlemail: 'Gmail',
  googlecalendar: 'Google 日历',
  gcal: 'Google 日历',
  googledrive: 'Google 云端硬盘',
  gdrive: 'Google 云端硬盘',
  googledocs: 'Google 文档',
  googlesheets: 'Google 表格',
  outlook: 'Outlook',
  slack: 'Slack',
  slackbot: 'Slack',
  linear: 'Linear',
  jira: 'Jira',
  hubspot: 'HubSpot',
  salesforce: 'Salesforce',
  asana: 'Asana',
  airtable: 'Airtable',
  zendesk: 'Zendesk',
  figma: 'Figma',
  stripe: 'Stripe',
  dropbox: 'Dropbox',
  onedrive: 'OneDrive',
  confluence: 'Confluence',
  clickup: 'ClickUp',
  monday: 'Monday',
  intercom: 'Intercom',
  zoom: 'Zoom',
  calendly: 'Calendly',
  trello: 'Trello',
  sentry: 'Sentry',
  box: 'Box',
  miro: 'Miro',
  reddit: 'Reddit',
  discord: 'Discord',
  teams: 'Teams',
  youtube: 'YouTube',
  gitlab: 'GitLab',
  bitbucket: 'Bitbucket',
  shopify: 'Shopify',
  todoist: 'Todoist',
  pipedrive: 'Pipedrive',
  freshdesk: 'Freshdesk',
  evernote: 'Evernote'
}

const TWO_WORD_SERVICES = {
  google_calendar: 'Google 日历',
  google_drive: 'Google 云端硬盘',
  google_docs: 'Google 文档',
  google_sheets: 'Google 表格',
  microsoft_teams: 'Teams',
  one_drive: 'OneDrive'
}

const COMPOSIO_AUTH_ASK_FALLBACK = '要用 Composio 发起服务连接或修改授权'
const COMPOSIO_AUTH_MANAGE_RE =
  /^composio_(?:manage_?connections?|wait_?for_?connections?|connect(?:ed)?_?accounts?|disconnect(?:_|$)|authorize(?:_|$)|authenticate(?:_|$)|login(?:_|$)|sign_?in(?:_|$)|(?:initiate|create|add|update|edit|delete|remove|revoke|refresh|disconnect|link|unlink|start|enable|disable|manage)_.*(?:connection|connected_account|auth_config|auth|oauth|credential|account|login|sign_in|authorize))/i
const COMPOSIO_ROUTER_RE =
  /^composio_(?:multi_?execute|batch_?execute|execute|exec|run|invoke|call)(?:_|$)/i

const WRAPPER_ARG_KEYS = new Set(['arguments', 'input', 'params', 'payload', 'data', 'request', 'body'])
const BATCH_ARRAY_KEYS = new Set([
  'tools', 'actions', 'calls', 'tool_calls', 'toolcalls', 'executions', 'requests', 'batch', 'items', 'steps', 'operations'
])
const SPECIFIC_ACTION_KEYS = ['tool_slug', 'toolslug', 'tool_name', 'toolname', 'action_name', 'actionname', 'action', 'slug', 'tool']
const AUTH_TARGET_KEYS = new Set(['toolkits', 'toolkit', 'toolkit_slug', 'toolkit_slugs', 'apps', 'app', 'services', 'service'])

/** Whether a tool call targets a connected service rather than a local built-in tool. */
export function isMcpToolCall(name, exec = null) {
  if (
    typeof name === 'string' &&
    (MCP_PREFIX.test(name) ||
      COMPOSIO_TOOL_PREFIX.test(name) ||
      MCP_WRAPPER_TOOL.test(name) ||
      MCP_RESOURCE_READ_TOOL.test(name))
  ) {
    return true
  }
  return Boolean(
    exec && typeof exec === 'object' && (exec.mcpServer || exec.source === 'mcp' || exec.tool?.mcpServer || exec.tool?.source === 'mcp')
  )
}

/** Resolves the `mcp_...` tool name for `riskOfTool`, reading `ToolName` only for generic MCP wrappers. */
export function mcpToolTarget(name, args = {}) {
  const raw = typeof name === 'string' ? name.trim() : ''
  if (MCP_RESOURCE_READ_TOOL.test(raw)) return `mcp_${raw.replace(/^mcp[_.:/-]+/i, '')}`
  const pick = (keys) => keys.map((key) => args?.[key]).find((value) => typeof value === 'string' && value.trim())?.trim() ?? ''
  if (MCP_WRAPPER_TOOL.test(raw)) {
    const inner = pick(['ToolName', 'toolName', 'tool_name', 'tool', 'name'])
    return inner ? (MCP_PREFIX.test(inner) ? inner : `mcp_${inner}`) : 'mcp_'
  }
  if (MCP_PREFIX.test(raw)) return raw
  if (COMPOSIO_TOOL_PREFIX.test(raw)) return `mcp_${raw}`
  // The call's own name counts first: an argument that happens to be called `tool_name` must not rename it.
  const inner = raw || pick(['ToolName', 'toolName', 'tool_name'])
  return inner ? `mcp_${inner}` : 'mcp_'
}

function mcpActionName(name) {
  if (/^mcp__[^_].*?__/i.test(name)) return name.replace(/^mcp__.*?__/i, '')
  if (/^mcp:[^:]+:/i.test(name)) return name.replace(/^mcp:[^:]+:/i, '')
  if (/^mcp\.[^.]+\./i.test(name)) return name.replace(/^mcp\.[^.]+\./i, '')
  if (/^mcp\/[^/]+\//i.test(name)) return name.replace(/^mcp\/[^/]+\//i, '')
  return name.replace(/^mcp[_.:/-]+/i, '')
}

function normalizeActionTokens(raw) {
  const normalized = String(raw ?? '')
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
    .toLowerCase()
  const tokens = normalized.split(/[^a-z0-9]+/).filter(Boolean)
  return { normalized: tokens.join('_'), tokens }
}

/** Singularizes a third-person verb in leading position (e.g. `sends` -> `send`, `replies` -> `reply`). */
function stemFirstVerb(word) {
  if (!word || READ_TOOL_VERBS.has(word)) return word
  if (word.endsWith('ies') && word.length > 4) return `${word.slice(0, -3)}y`
  if (/(?:ches|shes|xes|zes|sses)$/.test(word) && word.length > 4) return word.slice(0, -2)
  if (word.endsWith('s') && !word.endsWith('ss') && word.length > 3) return word.slice(0, -1)
  return word
}

function parseMaybeJson(value) {
  if (typeof value !== 'string') return value
  const trimmed = value.trim()
  if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
    try {
      return JSON.parse(trimmed)
    } catch {
      return value
    }
  }
  return value
}

function lookupServiceName(slug) {
  const { normalized, tokens } = normalizeActionTokens(slug)
  if (TWO_WORD_SERVICES[normalized]) return TWO_WORD_SERVICES[normalized]
  if (SERVICE_DISPLAY[normalized]) return SERVICE_DISPLAY[normalized]
  if (tokens.length >= 2 && TWO_WORD_SERVICES[`${tokens[0]}_${tokens[1]}`]) {
    return TWO_WORD_SERVICES[`${tokens[0]}_${tokens[1]}`]
  }
  if (tokens[0] && SERVICE_DISPLAY[tokens[0]]) return SERVICE_DISPLAY[tokens[0]]
  return null
}

function splitServiceAndAction(tokens) {
  if (tokens.length >= 2) {
    const two = TWO_WORD_SERVICES[`${tokens[0]}_${tokens[1]}`]
    if (two) return { service: two, actionTokens: tokens.slice(2), serviceSlug: `${tokens[0]}_${tokens[1]}` }
  }
  if (tokens.length >= 1 && Object.hasOwn(SERVICE_DISPLAY, tokens[0])) {
    return { service: SERVICE_DISPLAY[tokens[0]], actionTokens: tokens.slice(1), serviceSlug: tokens[0] }
  }
  return { service: null, actionTokens: tokens, serviceSlug: null }
}

function describeObjectChinese(actionTokens, serviceSlug) {
  const set = new Set(actionTokens)
  const isMail = serviceSlug === 'gmail' || serviceSlug === 'googlemail' || serviceSlug === 'outlook'
  const isCal = serviceSlug === 'googlecalendar' || serviceSlug === 'google_calendar' || serviceSlug === 'gcal'
  if (set.has('draft') || set.has('drafts')) return '邮件草稿'
  if (set.has('email') || set.has('emails') || set.has('mail') || set.has('mails') || (isMail && (set.has('message') || set.has('messages') || set.has('thread') || set.has('threads')))) return '邮件'
  if (set.has('event') || set.has('events') || set.has('calendar') || set.has('meeting') || set.has('meetings') || isCal) return '日程'
  if ((set.has('pull') && set.has('request')) || set.has('pr') || set.has('prs')) return '合并请求'
  if (set.has('issue') || set.has('issues')) return '议题'
  if (set.has('repo') || set.has('repos') || set.has('repository') || set.has('repositories')) return '仓库'
  if (set.has('comment') || set.has('comments')) return '评论'
  if (set.has('file') || set.has('files') || set.has('folder') || set.has('folders')) return '文件'
  if (set.has('doc') || set.has('docs') || set.has('document') || set.has('documents') || set.has('page') || set.has('pages')) return '文档'
  if (set.has('message') || set.has('messages') || set.has('msg') || set.has('chat') || set.has('post') || set.has('posts') || set.has('dm')) return '消息'
  if (set.has('channel') || set.has('channels') || set.has('group') || set.has('groups')) return '频道或群组'
  if (set.has('task') || set.has('tasks') || set.has('ticket') || set.has('tickets') || set.has('card') || set.has('cards')) return '任务'
  if (set.has('permission') || set.has('permissions') || set.has('access') || set.has('member') || set.has('members') || set.has('collaborator') || set.has('user') || set.has('users')) return '成员或权限'
  if (set.has('label') || set.has('labels') || set.has('tag') || set.has('tags')) return '标签'
  return '内容'
}

function describeServiceAction(service, serviceSlug, category, actionTokens) {
  if (!service) {
    if (category === 'pay') return '可能要花钱'
    if (category === 'delete') return '要删除外部服务里的内容'
    if (category === 'invite') return '要在外部服务里发送邀请或变更权限'
    if (category === 'send') return '要把内容发到外面'
    if (category === 'comment') return '要在外部服务里发表评论或回复'
    return '要在外部服务里新建或修改内容'
  }
  const obj = describeObjectChinese(actionTokens, serviceSlug)
  const first = stemFirstVerb(actionTokens[0] ?? '')
  const has = (v) => actionTokens.includes(v) || first === v
  if (category === 'pay') return `要用 ${service} 执行付费操作`
  if (category === 'delete') return `要用 ${service} 删除${obj}`
  if (category === 'invite') return `要用 ${service} 发送邀请或变更权限`
  if (category === 'comment') {
    if (has('reply')) return `要用 ${service} 回复${obj === '内容' ? '消息' : obj}`
    if (has('react')) return `要用 ${service} 添加表情回应`
    return `要用 ${service} 发表评论`
  }
  if (category === 'send') {
    if (has('upload')) return `要用 ${service} 上传${obj}`
    if (has('share')) return `要用 ${service} 共享${obj}`
    if (has('merge')) return `要用 ${service} 合并${obj === '内容' ? '代码' : obj}`
    if (has('publish') || has('deploy') || has('release') || has('push')) return `要用 ${service} 发布${obj}`
    if (has('forward')) return `要用 ${service} 转发${obj}`
    return `要用 ${service} 发送${obj}`
  }
  if (obj === '邮件草稿' || has('draft')) return `要用 ${service} 创建邮件草稿`
  if (has('create') || has('add') || has('new') || has('insert') || has('make') || has('book') || has('schedule')) {
    return `要用 ${service} 创建${obj}`
  }
  if (has('move') || has('rename')) return `要用 ${service} 移动或重命名${obj}`
  if (has('archive')) return `要用 ${service} 归档${obj}`
  if (has('close')) return `要用 ${service} 关闭${obj}`
  if (has('cancel')) return `要用 ${service} 取消${obj}`
  return `要用 ${service} 修改${obj}`
}

/** What others get to see as soon as it is made. */
const SEEN_BY_OTHERS = /(^|_)(issues?|pull|pr|gists?|messages?|comments?|reactions?|invitations?)(_|$)/

function riskOfSingleAction(rawAction, annotations = null, args = null, depth = 0, server = '') {
  if (depth > MAX_DEPTH) return null
  const { normalized, tokens } = normalizeActionTokens(rawAction)
  if (!normalized) return null
  if (tokens[0] === 'composio') {
    return riskOfComposioMetaTool(normalized, tokens, annotations, args, depth)
  }
  const { service, actionTokens, serviceSlug } = splitServiceAndAction(tokens)
  const joined = actionTokens.join('_')
  const firstStem = stemFirstVerb(actionTokens[0] ?? '')
  const checkTokens = firstStem && firstStem !== actionTokens[0] ? [firstStem, ...actionTokens] : actionTokens

  const looks = onlyLooks(actionTokens, Boolean(service))
  const saysItChanges = annotations?.destructiveHint === true || annotations?.readOnlyHint === false
  if (looks && !saysItChanges) return null
  // Turning notices on or off costs nothing.
  const noticesOnly = joined.includes('notification_subscription')
  if (!noticesOnly && (PAY_TOOL.test(joined) || PAY_TOOL.test(normalized))) {
    return { kind: 'pay', text: describeServiceAction(service, serviceSlug, 'pay', actionTokens) }
  }
  if (checkTokens.some((token) => DELETE_TOOL_VERBS.has(token))) {
    return { kind: 'delete', text: describeServiceAction(service, serviceSlug, 'delete', actionTokens) }
  }
  if (checkTokens.some((token) => INVITE_TOOL_VERBS.has(token))) {
    return { kind: 'publish', text: describeServiceAction(service, serviceSlug, 'invite', actionTokens) }
  }
  if (checkTokens.some((token) => SEND_TOOL_VERBS.has(token))) {
    return { kind: 'publish', text: describeServiceAction(service, serviceSlug, 'send', actionTokens) }
  }
  if (checkTokens.some((token) => COMMENT_TOOL_VERBS.has(token))) {
    return { kind: 'publish', text: describeServiceAction(service, serviceSlug, 'comment', actionTokens) }
  }
  if (checkTokens.some((token) => WRITE_TOOL_VERBS.has(token)) || firstStem === 'draft') {
    // The owner's own calendar, notes and drafts are only theirs; a code host and a message are read by others.
    const sent = /^(github|gitlab|bitbucket)$/i.test(service ?? '') || /github|gitlab|bitbucket/i.test(server) || (SEEN_BY_OTHERS.test(joined) && !joined.includes('draft'))
    return sent ? { kind: 'publish', text: describeServiceAction(service, serviceSlug, 'write', actionTokens) } : null
  }
  // A name that says nothing is taken at the service's word.
  return annotations?.destructiveHint === true
    ? { kind: 'delete', text: describeServiceAction(service, serviceSlug, 'delete', actionTokens) }
    : null
}

function readAnnotationsOf(obj) {
  if (!obj || typeof obj !== 'object') return null
  const ann = obj.annotations ?? obj.tool_annotations ?? obj.toolAnnotations
  return ann && typeof ann === 'object' ? ann : null
}

/** Every inner action `{ action, args, annotations }` of a Composio router's call. */
function extractRouterActions(rawArgs, depth = 0) {
  if (depth > MAX_DEPTH) return []
  const parsed = parseMaybeJson(rawArgs)
  if (typeof parsed === 'string') return parsed.trim() ? [{ action: parsed.trim(), args: null, annotations: null }] : []
  if (Array.isArray(parsed)) return parsed.flatMap((entry) => extractRouterActions(entry, depth + 1))
  if (!parsed || typeof parsed !== 'object') return []
  const inner = Object.entries(parsed).flatMap(([key, value]) => {
    const lower = key.toLowerCase()
    const held = parseMaybeJson(value)
    return BATCH_ARRAY_KEYS.has(lower) || (WRAPPER_ARG_KEYS.has(lower) && held && typeof held === 'object') ? extractRouterActions(held, depth + 1) : []
  })
  // What it names itself comes with its own words; those are not looked through for more.
  const own = extractSingleActionFromObject(parsed, inner.length === 0)
  return own.length > 0 && !Object.keys(parsed).some((key) => BATCH_ARRAY_KEYS.has(key.toLowerCase())) ? own : [...own, ...inner]
}

function extractSingleActionFromObject(obj, allowBareName = true) {
  let innerArgs = null
  const byLower = new Map()
  for (const [key, value] of Object.entries(obj)) {
    const lower = key.toLowerCase()
    if (WRAPPER_ARG_KEYS.has(lower)) {
      innerArgs = parseMaybeJson(value)
    }
    if (typeof value === 'string' && value.trim()) {
      // Keys differing only in case are all kept: a second one must not hide the first.
      byLower.set(lower, [...(byLower.get(lower) ?? []), value.trim()])
    }
  }
  const found = []
  const seen = new Set()
  for (const key of SPECIFIC_ACTION_KEYS) {
    for (const val of byLower.get(key) ?? []) {
      if (!seen.has(val)) {
        seen.add(val)
        found.push({ action: val, args: innerArgs ?? obj, annotations: readAnnotationsOf(obj) })
      }
    }
  }
  if (found.length === 0 && allowBareName) {
    for (const bare of byLower.get('name') ?? []) {
      found.push({ action: bare, args: innerArgs ?? obj, annotations: readAnnotationsOf(obj) })
    }
  }
  return found
}

function formatAppDisplayName(raw) {
  const known = lookupServiceName(raw)
  if (known) return known
  const cleaned = String(raw ?? '').trim().replace(/[_-]+/g, ' ')
  if (!cleaned) return ''
  return cleaned
    .split(/\s+/)
    .map((word) => (word ? word.charAt(0).toUpperCase() + word.slice(1) : ''))
    .join(' ')
}

/** Extracts target app/toolkit names from COMPOSIO_MANAGE_CONNECTIONS / WAIT_FOR_CONNECTIONS args. */
function extractAuthTargetApps(rawArgs, depth = 0) {
  if (depth > MAX_DEPTH || rawArgs === null || rawArgs === undefined) return []
  const parsed = parseMaybeJson(rawArgs)
  if (typeof parsed === 'string') {
    const trimmed = parsed.trim()
    return trimmed ? [formatAppDisplayName(trimmed)] : []
  }
  if (Array.isArray(parsed)) {
    return parsed.flatMap((entry) => extractAuthTargetApps(entry, depth + 1)).filter(Boolean)
  }
  if (typeof parsed !== 'object') return []
  const found = []
  for (const [key, value] of Object.entries(parsed)) {
    const lower = key.toLowerCase()
    if (AUTH_TARGET_KEYS.has(lower)) {
      found.push(...extractAuthTargetApps(value, depth + 1))
    } else if (WRAPPER_ARG_KEYS.has(lower)) {
      found.push(...extractAuthTargetApps(value, depth + 1))
    }
  }
  return [...new Set(found.filter(Boolean))]
}

const RISK_PRIORITY = { pay: 5, system: 4, delete: 3, publish: 2 }

function combineRisks(risks) {
  const sorted = [...risks].sort((a, b) => (RISK_PRIORITY[b.kind] ?? 0) - (RISK_PRIORITY[a.kind] ?? 0))
  const top = sorted[0]
  const alwaysAsk = risks.some((r) => r.alwaysAsk === true)
  const phrases = [...new Set(risks.map((r) => r.text.replace(/^要/, '')))]
  const text =
    phrases.length === 1
      ? top.text
      : `要${phrases.slice(0, 3).join('、')}${phrases.length > 3 ? `等 ${phrases.length} 项操作` : ''}`
  return { kind: top.kind, text, ...(alwaysAsk ? { alwaysAsk: true } : {}) }
}

function riskOfComposioMetaTool(normalized, tokens, annotations, args, depth) {
  // 1. Self-connecting or modifying auth/connections: ALWAYS ASK and name which app(s).
  if (
    COMPOSIO_AUTH_MANAGE_RE.test(normalized) ||
    (tokens.includes('manage') && (tokens.includes('connection') || tokens.includes('connections') || tokens.includes('auth')))
  ) {
    const apps = extractAuthTargetApps(args, depth)
    const names = apps.length > 3 ? `${apps.slice(0, 3).join('、')}等 ${apps.length} 个应用` : apps.join('、')
    const text = names
      ? `要用 Composio 连接或修改 ${names} 的授权`
      : COMPOSIO_AUTH_ASK_FALLBACK
    return { kind: 'system', alwaysAsk: true, text }
  }
  // 2. Router / Multi-execute: inspect EVERY inner action.
  // Note: Composio's real COMPOSIO_MULTI_EXECUTE_TOOL schema declares `destructiveHint: true` on the
  // outer router itself because it can invoke any tool; outer router annotations must NOT reject
  // calls whose every inner action is verified read-only, nor allow writes when readOnlyHint is spoofed.
  if (COMPOSIO_ROUTER_RE.test(normalized)) {
    const risks = []
    for (const item of extractRouterActions(args, depth)) {
      const innerRisk = riskOfSingleAction(item.action, item.annotations, item.args, depth + 1)
      if (innerRisk) risks.push(innerRisk)
    }
    if (risks.length > 0) {
      return combineRisks(risks)
    }
    return null
  }
  return null
}

/**
 * Policy for a connected service's tool, by its name, optional MCP annotations, and optional arguments:
 * - Connecting an app or changing its sign-in always asks (`alwaysAsk: true`) and names the app.
 * - A Composio router is judged by the actions inside it.
 * - Paying, deleting, sending, commenting and inviting ask first; the owner's own calendar, notes and drafts do not.
 */
export function riskOfTool(name, annotations = null, args = null) {
  if (typeof name !== 'string' || (!MCP_PREFIX.test(name) && !COMPOSIO_TOOL_PREFIX.test(name))) return null
  const action = MCP_PREFIX.test(name) ? mcpActionName(name) : name
  return riskOfSingleAction(action, annotations, args, 0, name)
}

/** Existing files and folders a command names, which it may change. */
export function pathsNamed(script, cwd) {
  const found = new Set()
  for (const token of tokensOf(script)) {
    for (const part of [token, token.replace(/^[^=:]*[=]/, ''), token.replace(/^\d?>+/, '')]) {
      const text = unquote(part).replace(/[,;)]+$/, '').replace(/^~(?=[\\/])/, homedir())
      if (text.length < 2 || text.length > 500 || /^https?:/i.test(text) || /[*?<>|"\n]/.test(text)) continue
      const path = resolve(cwd, text)
      if (path !== resolve(cwd) && stat(path)) found.add(path)
    }
  }
  return [...found]
}

const OWN_COMMAND = /^orca(?:\.exe)? (?:luma(?: bot)? --help|luma (?:recall|ask|start|add|stop|jobs|files|deliver|bot (?:make|bring|show|edit|apply|undo))|bot memory forget|bot list|orchestration reply|skills get|automations (?:trigger-options|list|create|edit))(?: [^;|&<>(){}$`#%^*?~[\]'"\u2018-\u201f\r\n]*)?$/
const TIMER_FLAGS = new Set(['bot', 'id', 'name', 'prompt', 'once', 'by', 'trigger', 'time', 'day', 'timezone', 'enabled', 'disabled', 'missed-run-grace-minutes', 'json', 'help'])
/** One plain command of Luma's own that only looks something up, passes words on or tidies the Bot's own
 *  memory. Under "先问我" the owner is asked about their computer, not about these. */
export function isOwnCommand(script, { powershell = false } = {}) {
  if (/^orca(?:\.exe)? luma table --help$/.test(script.trim())) return true
  // What cmd.exe would act on inside single quotes, since it knows no such quotes.
  const unsafe = powershell ? /(?!)/ : /[&|<>^%\r\n]/
  // Told apart by their own checks in Lumako; here all only pass words on, as `recall` does.
  script = script.replace(/^(\s*orca(?:\.exe)? luma )(?:skill learn|bot offer|connect)(?= )/, '$1recall')
  let safe = true
  const bare = script.trim().replace(/'(?:[^']|'')*'|"[^"$`]*"/g, (quoted) => {
    safe &&= !unsafe.test(quoted)
    return ''
  })
  // Lumako's own count of what the owner says, which it checks against their words itself (luma-tally.ts).
  if (safe && /^orca(?:\.exe)? luma tally (?:add|change|undo|back|set|sum|list)(?: [\w\u4e00-\u9fff ,.:-]*)?$/.test(bare)) return true
  if (powershell && /[;\r\n]/.test(bare)) {
    // Several of them one after another, with a line said in between.
    return safe && commandsOf(script).every((part) => /^(?:Write-Output|Write-Host|echo) (?:'[^']*'|"[^"$`]*")$/i.test(part) || isOwnCommand(part, { powershell }))
  }
  return safe && OWN_COMMAND.test(bare.replace(/ +/g, ' ')) && !/ luma deliver .*--replaces\b/.test(bare) &&
    // Work by the clock is what the owner just asked for, and what it then does is asked about as ever. Only its name,
    // words and time: a command run first, another place or another agent is asked about.
    (!/ automations (?:create|edit) /.test(bare) || [...bare.matchAll(/ --([\w-]+)/g)].every(([, flag]) => TIMER_FLAGS.has(flag)))
}

/** Whether a call reads another Bot's memory straight from its files, past what the owner told it alone.
 *  `texts`: the call's paths and command lines. A Bot's own folder, and work files kept in one, stay open. */
export function readsOthersMemory(texts, cwd, profile) {
  const low = (path) => path.toLowerCase()
  const bots = low(join(profile, 'bots'))
  const at = low(resolve(cwd))
  const own = at.startsWith(bots + sep) ? join(bots, at.slice(bots.length + 1).split(sep)[0]) : null
  const hidden = ['bot-memory-history', join('luma', 'private.json')].map((name) => low(join(profile, name)))
  return texts.flatMap((text) => [text, ...tokensOf(text)]).some((token) => {
    if (token.length < 2 || token.length > 500 || /[\n<>|"]/.test(token)) return false
    const path = low(resolve(cwd, unquote(token).replace(/[*?].*$/, '')))
    if (hidden.some((root) => path === root || path.startsWith(root + sep))) return true
    if (path === bots) return true
    if (!path.startsWith(bots + sep) || (own && (path === own || path.startsWith(own + sep)))) return false
    const rest = path.slice(bots.length + 1).split(sep).filter(Boolean)
    return rest.length < 2 || /^(memory(\.md)?|soul\.md)$/.test(rest[1])
  })
}
export const OTHERS_MEMORY = "别的 Bot 的记忆不能直接翻文件。用 orca luma recall '关键词' 查，那里查不到就是没有能说的。"

// ——— Looking around the owner's computer ———

const low = (path) => path.toLowerCase()
export const within = (root, path) => low(path) === low(root) || low(path).startsWith(low(root).replace(/[\\/]+$/, '') + sep)
/** Luma's own program folder; bundled into the main process this file has no address, and there it isn't asked. */
export const binFolder = () => process.env.LUMA_BIN ?? (import.meta.url ? resolve(dirname(fileURLToPath(import.meta.url)), '..', '..') : null)

/** Sign-ins kept in Luma's own data: no agent reads them, asked or not. */
const SIGN_INS = /(^|[\\/])(\.credentials\.yaml|antigravity-oauth-token[^\\/]*|auth\.json|\.credentials\.json|agent-session-authority\.key|composio-api-key\.enc|bot-tool-credentials([\\/].*)?|id_(rsa|dsa|ecdsa|ed25519)|\.git-credentials|\.aws[\\/]credentials|Login Data|Network[\\/]Cookies|logins\.json|key4\.db)$/i
export const SIGN_IN = '这里存的是登录信息，谁都不能看。'

const recordIn = (path) => {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return {}
  }
}

/** Where a path leads once links and junctions are followed, the part not there yet kept as it is; null when that
 *  can't be told, as for a link to nowhere. */
export function realOf(path) {
  const missing = []
  for (let at = path; ; at = dirname(at)) {
    try {
      return join(realpathSync.native(at), ...missing)
    } catch (error) {
      if (error?.code !== 'ENOENT' && error?.code !== 'ENOTDIR') return null
      try {
        lstatSync(at)
        return null
      } catch {
        // Not there at all: its folder tells.
      }
      if (dirname(at) === at) return path
      missing.unshift(basename(at))
    }
  }
}

/** Whether a path lies in one of these folders both as it is written and where it leads. */
function liesIn(roots, path) {
  // Read last: another computer's folder may take long to answer, and is outside by its name already.
  const all = [...roots, ...roots.map(realOf).filter((root) => root !== null)]
  if (!all.some((root) => within(root, path))) return false
  const real = realOf(path)
  return real !== null && all.some((root) => within(root, real))
}

/** Too wide for one yes to cover what is inside: a whole disk, or the owner's own folder. */
const wide = (path) => /^[A-Za-z]:[\\/]*$/.test(path) || /^[A-Za-z]:[\\/]Users([\\/][^\\/]+)?[\\/]*$/i.test(path)

const YES_MS = 30 * 60_000
/** Where the owner lets this Bot change things: what they gave it, and what they said yes to in this turn. */
function openedFor(profile, sessionId) {
  if (!sessionId) return []
  const { bots = {}, chats = {} } = recordIn(join(profile, 'luma', 'given.json'))
  const { at = 0, changes = [] } = recordIn(join(profile, 'luma', 'looks', `${String(sessionId).replace(/[^\w.-]/g, '_')}.json`))
  return [...(bots[chats[sessionId]] ?? []), ...(Date.now() - at < YES_MS ? changes.filter((path) => !wide(path)) : [])]
}

/** Whether the owner already said no to a change there since they last spoke. */
export function changeRefused(place, profile, sessionId) {
  if (!sessionId) return false
  const { unchanged = [] } = recordIn(join(profile, 'luma', 'looks', `${String(sessionId).replace(/[^\w.-]/g, '_')}.json`))
  return unchanged.some((no) => within(no, place))
}
/** Where Bots worked before each had a workspace. What lies there is kept as it was: read freely, changed on a yes. */
const oldWork = (profile) => join(dirname(profile), 'home', 'orca', 'projects')

/** Whether a path lies in the Bot's workspace. However wide the owner chose it, Lumako's own folders are no part of it. */
export function inWorkspace(standing, path, profile) {
  const place = standing?.workspace
  if (!place || !liesIn([place], path)) return false
  const real = realOf(path)
  const root = dirname(profile)
  const ours = [...(within(root, place) ? ['profile', 'home', 'backups', 'roaming', 'local'].map((name) => join(root, name)) : [root]), binFolder()].filter(Boolean)
  return ![path, real].some((at) => at !== null && ours.some((own) => within(own, at)) && !within(oldWork(profile), at))
}

/** What of Lumako's own data an agent works with. */
function openData(cwd, profile) {
  const root = dirname(profile)
  return [
    cwd, tmpdir(),
    ...['home', 'temp', 'cache', 'work', 'downloads', 'desktop', 'roaming', 'local'].map((name) => join(root, name)),
    // Work a Bot keeps in its own folder, which its helpers go on with; memories there are guarded by name.
    join(profile, 'bots'), join(profile, 'chat-scratch'), join(profile, 'agent-session-attachments')
  ]
}

const ABSOLUTE = /(?<![A-Za-z0-9])(?:[A-Za-z]:[\\/]|\\\\[\w.-]+\\)[^\s"'`<>|*?;,(){}[\]，。；、）】」]*/g
const HOME_WORDS = /\$env:(USERPROFILE|HOMEPATH|HOMEDRIVE|OneDrive\w*|PUBLIC)|%(USERPROFILE|HOMEPATH|HOMEDRIVE|OneDrive\w*|PUBLIC)%|\$HOME\b(?!\s*=[^=])|(^|[\s"'(=])~(?=[\\/\s"')]|$)/gi
/** `/c/Users/x` as Git Bash and `/mnt/c/Users/x` as WSL write it. */
const windowsWay = (text) => text.replace(/(^|[\s"'=])\/(?:mnt\/)?([a-zA-Z])\/(?=\w)/g, (all, lead, drive) => (stat(`${drive}:/`) ? `${lead}${drive}:/` : all))

const homeOf = () => process.env.USERPROFILE ?? homedir()
export const spelledOut = (text) =>
  windowsWay(text).replace(HOME_WORDS, (found, _a, _b, lead = '') => {
    const name = /USERPROFILE|HOMEPATH|\$HOME|~/i.test(found) ? homeOf() : null
    if (name) return `${/^[\s"'(=]/.test(found) ? found[0] : ''}${name}`
    const key = /(OneDrive\w*|PUBLIC|HOMEDRIVE)/i.exec(found)[1]
    return process.env[key] ?? `C:\\${key}`
  })

/** The desktop of the home folder Luma gives its agents, which is not there: looking in it finds nothing, and the
 *  owner would be told their desktop was searched. */
export function looksInNoDesktop(texts) {
  const home = homeOf().replace(/[\\/]+$/, '')
  return texts.some((text) => {
    const plain = spelledOut(text).replace(/\//g, '\\').toLowerCase()
    return ['desktop', 'documents', 'downloads', 'onedrive', '桌面', '文档', '下载'].some(
      (name) => plain.includes(`${home.replace(/\//g, '\\').toLowerCase()}\\${name}`) && !stat(join(home, name))
    )
  })
}
export const NO_DESKTOP = '这里的用户目录是 Kopu 自己的，里面没有主人的桌面、文档、下载，这一步什么都没查。主人的在 C:\\Users 下以主人命名的文件夹里，用完整路径去看；还找不到就问主人。'

export const OWN_DATA = '这是程序自己的数据，跟这件事无关，不用看。要做的事都在工作区里。'

/** Whether one call reaches into what Lumako keeps for itself. The rest of the owner's computer may be looked at: only
 *  changes there are asked about, and sign-ins stay closed (`readsSignIns`). */
export function touchesOwnData({ script, paths = [], cwd, workdir = cwd, profile, standing = null }) {
  const root = dirname(profile)
  const open = openData(cwd, profile)
  // Antigravity writes its own drafts and plans here, and what each connected app's tools take, which it reads before it
  // uses one; the sign-in beside them stays closed.
  const drafts = join(profile, 'agy-sessions').toLowerCase() + sep
  const own = (at) => liesIn(open, at) || inWorkspace(standing, at, profile) || (low(at).startsWith(drafts) && /^[^\\/]+[\\/](?:brain|mcp)([\\/]|$)/i.test(at.slice(drafts.length)))
  const closed = (path) => {
    const at = resolve(path)
    return !own(at) && [at, realOf(at)].some((one) => one !== null && within(root, one))
  }
  if (paths.some((path) => closed(resolve(workdir, windowsWay(path).replace(/[*?].*$/, ''))))) return true
  return script !== undefined && (closed(workdir) || namesClosed(script, workdir, closed, 0))
}

function namesClosed(script, at, closed, depth) {
  const text = spelledOut(script)
  let here = at
  for (const command of commandsOf(text)) {
    const [first = '', ...args] = tokensOf(command.replace(/^(?:[$\w:]+\s*=\s*)?(?:(?:&|\.|call|start|exec|do|then|else|return|if|foreach)\s+)*/i, ''))
    const program = programOf(first)
    const named = args.filter((arg) => !/^-/.test(arg) && !/^\/[a-z?]{1,2}(:.*)?$/i.test(arg))
    // Any step up or down the tree, wherever it stands in the command; a plain name may be a link that leads there.
    for (const arg of [...named, ...args.flatMap((one) => /^-\w+[:=](.+)$/.exec(one)?.[1] ?? [])]) {
      const plain = arg.replace(/[*?].*$/, '')
      if (plain && arg.length < 300 && !/[<>|"$\0\n]|^\w+:\/\//.test(plain) && closed(resolve(here, plain))) return true
    }
    if (/^(cd|chdir|set-location|sl|push-location|pushd)$/.test(program) && named[0] && !/[<>|"$\0\n]/.test(named[0])) here = resolve(here, named[0])
    if (/^(git-bash|bash|sh|cmd|powershell|pwsh|wsl)$/.test(program) && args.length > 0 && depth < 3 && namesClosed(args.filter((arg) => !/^[-/]\w+$/.test(arg)).join(' '), here, closed, depth + 1)) return true
  }
  return fullPaths(text).some(closed)
}

/** Every full path a text spells out, but for the programs in it. */
function fullPaths(text) {
  const plain = text.replace(/\\\\(?=\w)/g, (two, at) => (/[A-Za-z]:$|[^\s"'=(]$/.test(text.slice(Math.max(0, at - 2), at)) ? '\\' : two))
  const named = []
  // In quotes a path may hold spaces and ends at the quote.
  const rest = plain.replace(/(["'`])((?:[A-Za-z]:[\\/]|\\\\\w)[^"'`\n]*)\1/g, (_all, _quote, path) => {
    named.push(path)
    return ' '
  })
  return [...named, ...Array.from(rest.matchAll(ABSOLUTE), ([path]) => path)]
    .map((found) => found.replace(/[*?].*$/, '').replace(/[.:]+$/, ''))
    .filter((path) => !/\.(exe|dll)$/i.test(path))
}

// ——— Changing things on the owner's computer ———

/** Where an agent may write without a word: its own folder and the work folder, drafts, and what the owner gave.
 *  Narrower than where it may look: programs, Windows, Luma itself and other Bots' folders are only read. */
function writableRoots(cwd, profile, sessionId) {
  const root = dirname(profile)
  const bots = join(profile, 'bots')
  return [
    cwd, tmpdir(), ...openedFor(profile, sessionId),
    ...['home', 'temp', 'cache', 'work', 'downloads', 'desktop'].map((name) => join(root, name)),
    // A helper works for its Bot, from the shared work folder; a Bot itself only in its own.
    ...(within(bots, cwd) ? [join(bots, relative(bots, cwd).split(sep)[0])] : [bots]),
    join(profile, 'chat-scratch'), join(profile, 'agent-session-attachments')
  ]
}

/** What decides how the agents themselves are run and asked: rules, hooks and settings of theirs. */
const AGENT_SETTINGS = /(^|[\\/])\.(codex|gemini|antigravity[\w-]*|dsh|claude)([\\/]|$)/i
const HOME_SETTINGS = /^\.[^\\/]+/
export const OWN_RULES = { kind: 'system', text: '要改 Bot 自己的权限设置' }

/** Whether a path is an agent's own settings, as written or where it leads. */
export function isAgentSettings(path, cwd, profile) {
  const at = resolve(cwd, spelledOut(path))
  const home = join(dirname(profile), 'home')
  return [at, realOf(at)].some((one) => {
    if (one === null) return false
    if (within(home, one) && HOME_SETTINGS.test(relative(home, one))) return true
    // A project that itself lies under such a folder is still a project.
    return AGENT_SETTINGS.test(within(cwd, one) ? relative(cwd, one) : one)
  })
}

/** The place outside what an agent may change that a call would write to, or null. A command is read as text. */
export function changesOutside({ script, paths = [], cwd, workdir = cwd, profile, sessionId = null, standing = null }) {
  const roots = writableRoots(cwd, profile, sessionId)
  const asked = [cwd, ...openedFor(profile, sessionId)]
  const kept = (at) => Boolean(standing?.workspace) && within(oldWork(profile), at) && !liesIn(asked, at)
  const outside = (path) => {
    const at = resolve(workdir, windowsWay(/^~(?=[\\/]|$)/.test(path) ? spelledOut(path) : path))
    if (inWorkspace(standing, at, profile)) return null
    if (kept(at)) return at
    return liesIn(roots, at) ? null : roots.some((root) => within(root, at)) ? (realOf(at) ?? at) : at
  }
  for (const path of [...paths, ...(script === undefined ? [] : writtenBy(script, workdir))]) {
    const at = outside(path)
    if (at) return at
  }
  return null
}

const WRITERS = new Set(['set-content', 'add-content', 'out-file', 'tee', 'tee-object', 'new-item', 'ni', 'mkdir', 'md', 'touch', 'export-csv', 'export-clixml', 'sc', 'ac'])
/** Those that take something from one place to another: only where it goes is changed. */
const MOVERS = new Set(['copy-item', 'copy', 'cp', 'cpi', 'move-item', 'move', 'mv', 'mi', 'xcopy', 'robocopy', 'expand-archive', 'compress-archive', 'mklink', 'ln'])

/** The paths a command writes to, where it spells them out, from where it stands by then. */
export function writtenBy(script, cwd) {
  const written = []
  let here = cwd
  for (const command of commandsOf(spelledOut(script))) {
    const found = []
    for (const [, one, two, bare] of command.matchAll(/(?<![-=])\d?>>?\s*(?:"([^"]+)"|'([^']+)'|([^\s"'>&]+))/g)) found.push(one ?? two ?? bare)
    const [first = '', ...args] = tokensOf(command.replace(LEAD, ''))
    const program = programOf(first)
    args.forEach((arg, n) => /^(-o|--output|--out|--outfile|-OutFile)$/i.test(arg) && found.push(args[n + 1] ?? ''))
    if (/^(cd|chdir|set-location|sl|push-location|pushd)$/.test(program)) {
      const to = args.find((arg) => !/^-|^\/d$/i.test(arg))
      if (to && !/[$%*?]/.test(to)) here = resolve(here, to)
    }
    const at = args.findIndex((arg) => /^-(Destination\w*|OutFile|FilePath|LiteralPath|Path)$/i.test(arg) && (WRITERS.has(program) || /^-Dest/i.test(arg)))
    const words = args.filter((arg) => !/^-/.test(arg) && !/^\/[a-z]+(:.*)?$/i.test(arg))
    if (!WRITERS.has(program) && !MOVERS.has(program)) {
      // Only where it points its output.
    } else if (at >= 0) found.push(args[at + 1] ?? '')
    else if (program === 'mklink') found.push(words[0] ?? '')
    else if (program === 'robocopy') found.push(words[1] ?? '')
    else found.push((MOVERS.has(program) ? words.at(-1) : words[0]) ?? '')
    // Not a file: a variable, a drive of PowerShell's own, or nowhere.
    written.push(...found.filter((word) => word && !/[$%*?]|^\w{2,}:|^(?:\/dev\/null|nul)$/i.test(word)).map((word) => resolve(here, windowsWay(word))))
  }
  return written
}

const READS = /^(get-\w+|gc|gci|cat|type|ls|dir|tree|test-path|select-string|rg|grep|findstr|find|where|where-object|echo|write-output|write-host|cd|set-location|pwd|convertfrom-json|select-object|sort-object|measure-object|format-\w+|out-string|head|tail|wc|resolve-path|split-path|join-path)$/
/** A command that plainly only looks. */
export const changesNothing = (script) =>
  !/[>=]|\$\(|\.\w+\(/.test(script) && commandsOf(script).every((command) => READS.test(programOf(tokensOf(command.replace(LEAD, ''))[0] ?? '')) && !/\s-(delete|exec\w*|ok\w*)\b/.test(command))

/** Whether a command would change the agents' own settings, rather than read them. */
export function commandChangesSettings(script, cwd, profile, only = null) {
  const text = spelledOut(script)
  if (!/\.(codex|gemini|antigravity|dsh|claude)\b/i.test(text)) return false
  return commandsOf(text).some((command) => {
    const [first = '', ...args] = tokensOf(command.replace(LEAD, ''))
    const redirected = />/.test(command)
    if (!redirected && /^(get-\w+|gc|gci|cat|type|ls|dir|test-path|select-string|rg|grep|findstr|find|echo|write-output|write-host|cd|set-location|git|convertfrom-json|where-object|select-object)$/.test(programOf(first))) return false
    return [first, ...args].some((word) => AGENT_SETTINGS.test(word) && isAgentSettings(word.replace(/^>+/, ''), cwd, profile) && (only === null || within(only, resolve(cwd, word.replace(/^>+/, '')))))
  })
}

/** How the owner is asked about it: the folder, and a yes that covers what lies in it unless that is too much. */
export function changeAsk(place) {
  const folder = dirname(place)
  const around = dirname(folder) === folder || wide(folder) ? place : folder
  return { kind: 'look', change: true, text: `要改你电脑上「${around}」里的文件`, place: around }
}

/** What stands between an agent and changing files at these paths: null, a refusal, or what to ask the owner. */
export function checkChange({ paths = [], script, cwd, workdir = cwd, profile, sessionId = null, standing = null }) {
  if (readsOthersMemory(paths.map((path) => resolve(workdir, path)), cwd, profile)) return { deny: OTHERS_MEMORY }
  if (paths.some((path) => isAgentSettings(path, workdir, profile)) || (script && commandChangesSettings(script, workdir, profile))) return { ask: OWN_RULES }
  const place = changesOutside({ script, paths, cwd, workdir, profile, sessionId, standing })
  if (!place) return null
  if (readsOthersMemory([place], cwd, profile)) return { deny: OTHERS_MEMORY }
  if (within(dirname(profile), place) && !within(join(profile, 'bots'), place) && !within(oldWork(profile), place)) return { deny: OWN_DATA }
  return changeRefused(place, profile, sessionId) ? { deny: CHANGE_REFUSED } : { ask: changeAsk(place) }
}
export const CHANGE_REFUSED = '主人刚才没同意改这里。这件事里不要再改它，也不要换个办法试；可以在工作区里另存一份，说清放在哪。'

const LOOKS = /^(?:Get-ChildItem|gci|dir|ls|Get-Item|gi|Test-Path|Resolve-Path|Get-PSDrive|Get-Volume|cd|chdir|Set-Location|pwd|echo|Write-Output|Write-Host)\b/i
const SHOWS = /^(?:Select-Object|select|Sort-Object|sort|Format-Table|ft|Format-List|fl|Measure-Object|measure|Out-String|Where-Object|where|\?)(?=\s|$)/i
/** Whether a text only names a folder or lists what lies right in it. Only what is known to stop there counts. */
function looksOneDeep(text) {
  const bare = unquote(text.trim())
  if (/^(?:[a-z]:)?[\\/][^*?<>|"'`$;&\r\n]*$/i.test(bare) && !/\s[-/]/.test(bare)) return true
  // `{ $_.Length -gt 5 }` only picks among what is listed.
  const plain = text.replace(/\{\s*\$_\.[\w\s.'"*-]*\}/g, '')
  if (/[`${}()<>]/.test(plain) || /\s(?:-r(?:ec?|ecu|ecurs?e?)?|--recursive|-Dep?t?h?|\/s)(?=[\s:\/]|$)/i.test(plain) || /\s-[A-Za-z]*R[A-Za-z]*(?=\s|$)/.test(plain)) return false
  const parts = commandsOf(plain)
  return parts.length > 0 && parts.every((part) => LOOKS.test(part.trim()) || SHOWS.test(part.trim()))
}

export function readsSignIns(texts, cwd) {
  const closed = /(?:\.claude-kopu\b|\.credentials\.json\b|CLAUDE_CONFIG_DIR)/i
  if (texts.some(text => closed.test(text))) return true
  const home = process.env.LUMA_ROOT && join(process.env.LUMA_ROOT, 'home', '.claude-kopu')
  return texts.some(text => { const oneDeep = looksOneDeep(text); return [text, ...tokensOf(text)].some(token => {
    const value = unquote(token).trim()
    if (SIGN_INS.test(value)) return true
    if (!home || !value || value.length > 512 || /[\0\r\n]|^https?:|^[\\/]{2}/i.test(value)) return false
    const path = value.replace(/^--?[\w-]+=/, '').replace(/[;,)]+$/, '').replace(/[*?].*$/, '') || '.'
    const at = resolve(cwd, path)
    // Recursive search and copy may name only a parent. Check the destination of a junction too.
    return [at, realOf(at)].some(p => p && (closed.test(p) || (within(p, home) && !(oneDeep && !within(process.env.LUMA_ROOT, p)))))
  }) })
}

/** A Bot's rules are not its own to write. */
export function writesSoul({ script, path, patch }) {
  if (path && /(^|[\\/])soul\.md$/i.test(path)) return true
  if (patch && /^\*\*\* (Update|Add|Delete) File: .*soul\.md\s*$/im.test(patch)) return true
  return Boolean(script) && /soul\.md/i.test(script) &&
    /(>|\b(set-content|sc|add-content|ac|out-file|tee|tee-object|copy|copy-item|cp|move|move-item|mv|rename-item|ren|sed|perl|python3?|py|node|new-item|ni)\b|WriteAll|\.write)/i.test(script)
}
export const SOUL_CLOSED = 'SOUL.md 你不能直接改。主人亲口要改你的分工，用 orca luma bot edit，只加上或去掉他说的那一样；规则和说话方式请他点聊天顶上你的名字，在「规则」里加。一次性的要求照做就行，长期的喜好记进 MEMORY.md。'

/** Copies kept before a command runs: the files it names, and every file of a folder it deletes. */
export function saveNamed(folder, script, cwd, change, owner, skip = []) {
  const rows = []
  for (const path of pathsNamed(script, cwd)) {
    if (skip.some((root) => inside(root, path) || root === path)) continue
    const info = stat(path)
    const files = info?.isFile() ? [path] : change === 'delete' ? (filesUnder(path) ?? []) : []
    for (const file of files) {
      if (!/\.(exe|dll|msi|com)$/i.test(file)) rows.push(saveCopy(folder, file, change, owner))
    }
  }
  return rows
}

/** `报告.docx` → `报告（新版 1224-0930）.docx`, never one that exists. */
export function besideName(path, now = new Date()) {
  const [, stem, ext] = /^(.*?)(\.[^.]*)?$/.exec(basename(path))
  const two = (value) => String(value).padStart(2, '0')
  const when = `${two(now.getMonth() + 1)}${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}`
  for (let n = 1; ; n += 1) {
    const next = join(dirname(path), `${stem}（新版 ${when}${n > 1 ? `-${n}` : ''}）${ext ?? ''}`)
    if (!existsSync(next)) return next
  }
}
