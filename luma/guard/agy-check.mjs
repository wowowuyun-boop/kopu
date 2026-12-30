// Antigravity's own `PreToolUse` hook, run once per call that can change something: keeps a copy of what the
// call is about to change, and answers `force_ask` for deleting, publishing and spending, so Antigravity asks
// even in full access. No output leaves every other call to Antigravity itself.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { madeBook } from './made.mjs'
import { breaksChecks, neverAllowed, OWN_CHECKS } from './never.mjs'
import { CLOCK, ownWork } from './own-work.mjs'
import { checkChange, inside, isMcpToolCall, OWN_DATA, isOwnCommand, looksInNoDesktop, mcpToolTarget, NO_DESKTOP, OTHERS_MEMORY, readsOthersMemory, readsSignIns, SIGN_IN, SOUL_CLOSED, writesSoul, riskOfCommand, riskOfTool, saveCopy, saveNamed, touchesOwnData } from './guard-core.mjs'

const first = (args, keys) => keys.map((key) => args[key]).find((value) => typeof value === 'string' && value)

const placesIn = (args) =>
  Object.entries(args).flatMap(([key, value]) =>
    typeof value === 'string' && value && value.length < 500 && !/\n/.test(value) &&
    (/path|dir|folder|file|root|cwd/i.test(key) || /^([A-Za-z]:[\\/]|\\\\|~)/.test(value)) && !/^https?:/i.test(value)
      ? [value.replace(/^file:\/\/\/?/i, '')]
      : []
  )
/** The files a call would change: told by the names of its words, as the rest is what goes into them. */
const targetsIn = (args) =>
  Object.entries(args).flatMap(([key, value]) =>
    /path|file|dir|folder|destination|target/i.test(key) && !/content|description|instruction|type|code/i.test(key)
      ? [value].flat().filter((one) => typeof one === 'string' && one && one.length < 500 && !/\n/.test(one)).map((one) => one.replace(/^file:\/\/\/?/i, ''))
      : []
  )
/** Its own questions, notes and helpers name paths without looking into them. */
const resolvable = (name) => !/ask_|notify|task_boundary|subagent|finish|memory/i.test(name)

const ownPath = (folder, sessionId) => join(folder, 'own', `${String(sessionId).replace(/[^\w.-]/g, '_')}.json`)
const readOwn = (folder, sessionId) => {
  try {
    return JSON.parse(readFileSync(ownPath(folder, sessionId), 'utf8'))
  } catch {
    return {}
  }
}

/** What this agent made, as its last check left it; nothing is taken in. */
export const agyOwn = (folder, sessionId) => ownWork(folder, sessionId, readOwn(folder, sessionId))

/** Takes in what the calls before this one made: this hook only runs before a call, so the last one is seen by the
 *  next, and by Luma when the turn ends. `next` is what the call now starting will do. */
export function settleAgyCalls({ folder, sessionId }, next = null) {
  if (!sessionId) return ownWork(folder, sessionId)
  const kept = readOwn(folder, sessionId)
  const own = ownWork(folder, sessionId, kept)
  const made = madeBook(folder, sessionId)
  const now = Date.now()
  for (const call of kept.calls ?? []) {
    if (call.script !== undefined) {
      own.ran(call.from, now)
      made.ran(call.script, call.cwd, call.from - CLOCK)
    } else if (existsSync(call.path)) {
      if (call.fresh) call.fresh.filter((path) => existsSync(path)).forEach(own.wrote)
      made.wrote(call.path, call.whole, call.wasMine, call.from - CLOCK)
    }
  }
  const call = next?.path ? { ...next, wasMine: made.isMine(next.path) } : next
  if (kept.calls?.length || call) {
    mkdirSync(join(folder, 'own'), { recursive: true })
    writeFileSync(ownPath(folder, sessionId), JSON.stringify({ ...own.state(), calls: call ? [call] : [] }))
  }
  return own
}

/** A path with the folders that will be made for it. */
const freshOf = (path) => {
  const fresh = []
  for (let at = path; !existsSync(at) && dirname(at) !== at; at = dirname(at)) fresh.push(at)
  return fresh
}

const localPathsIn = (args) =>
  Object.values(args).filter(
    (value) =>
      typeof value === 'string' &&
      value &&
      value.length < 500 &&
      !/\n/.test(value) &&
      !/^https?:/i.test(value) &&
      /^(?:[A-Za-z]:[\\/]|\\\\|~[\\/])|(^|[\\/])\.\.[\\/]/.test(value)
  )

const localCommandIn = (args) =>
  Object.entries(args).find(([key, value]) => typeof value === 'string' && value && /^(command|commandline|cmd|script)$/i.test(key))?.[1]

const unwrapMcpArgs = (args) =>
  args && typeof args.Arguments === 'object' && args.Arguments !== null
    ? args.Arguments
    : args && typeof args.arguments === 'object' && args.arguments !== null
      ? args.arguments
      : args

export function checkAgyCall({ toolCall, cwd }, { folder, sessionId = null, scratch = [tmpdir()], standing = null }) {
  const { id, name = '', args = {} } = toolCall ?? {}
  const undo = join(folder, 'undo')
  const owner = { sessionId }
  const at = resolve(cwd ?? process.cwd(), first(args, ['Cwd', 'WorkingDirectory', 'cwd']) ?? '.')
  const mcp = isMcpToolCall(name, toolCall)
  const mcpArgs = mcp ? unwrapMcpArgs(args) : args
  const mcpTarget = mcp ? mcpToolTarget(name, args) : null
  const script = mcp ? localCommandIn(mcpArgs) : first(args, ['CommandLine', 'Command', 'command', 'Input', 'input'])
  const path = mcp ? undefined : first(args, ['TargetFile', 'AbsolutePath', 'Path', 'DirectoryPath', 'file_path', 'path'])
  const texts = [
    ...Object.values(args).filter((value) => typeof value === 'string'),
    ...(mcpArgs !== args ? Object.values(mcpArgs).filter((value) => typeof value === 'string') : [])
  ]
  const writing = !mcp && /write|edit|replace|create|patch/i.test(name) && path ? resolve(at, path) : null
  const own = settleAgyCalls({ folder, sessionId }, !mcp && /command|shell|terminal|exec/i.test(name) && script
    ? { from: Date.now(), script, cwd: at }
    : writing ? { from: Date.now(), path: writing, whole: /write|create/i.test(name), fresh: freshOf(writing) } : null)
  if (writing && inside(folder, writing)) return { decision: 'deny', reason: OWN_DATA }
  if (readsOthersMemory(texts, at, dirname(folder))) return { decision: 'deny', reason: OTHERS_MEMORY }
  const changes = !mcp && /write|edit|replace|create|patch/i.test(name)
  const shell = !mcp && /command|shell|terminal|exec/i.test(name) && Boolean(script)
  if (!changes && readsSignIns(texts, at)) return { decision: 'deny', reason: SIGN_IN }
  if (writesSoul({ script: shell ? script : undefined, path: changes ? path : null })) return { decision: 'deny', reason: SOUL_CLOSED }
  if (!changes && looksInNoDesktop(shell ? [script] : mcp ? localPathsIn(mcpArgs) : placesIn(args))) return { decision: 'deny', reason: NO_DESKTOP }
  if (shell && breaksChecks(script)) return { decision: 'deny', reason: OWN_CHECKS }
  if (standing?.level === 'all') {
    const never = resolvable(name)
      ? neverAllowed({
          ...(shell ? { script } : mcp ? { ...(script ? { script } : {}), paths: localPathsIn(mcpArgs) } : { paths: changes || /delete|remove|move|rename|copy|generate_image/i.test(name) ? targetsIn(args) : placesIn(args) }),
          changes: changes || (!mcp && /delete|remove|move|rename|copy|generate_image/i.test(name)),
          cwd: resolve(cwd ?? process.cwd()),
          workdir: at,
          profile: dirname(folder),
          standing
        })
      : null
    if (never) return { decision: 'deny', reason: never }
    const risk = shell
      ? riskOfCommand(script, { cwd: at, scratch, mine: own.has })
      : mcpTarget
        ? riskOfTool(mcpTarget, toolCall.annotations ?? args.annotations ?? null, mcpArgs)
        : null
    if (shell) saveNamed(undo, script, at, risk?.kind === 'delete' ? 'delete' : 'edit', owner, [folder])
    else if (path && /delete|remove/i.test(name)) saveNamed(undo, `"${resolve(at, path)}"`, at, 'delete', owner, [folder])
    else if (writing) saveCopy(undo, writing, 'edit', owner)
    if (risk?.kind === 'pay' || risk?.alwaysAsk) {
      if (id) {
        mkdirSync(join(folder, 'asks'), { recursive: true })
        writeFileSync(
          join(folder, 'asks', `${String(id).replace(/[^\w.-]/g, '_')}.json`),
          JSON.stringify({ at: Date.now(), ...risk, detail: (script ?? path ?? mcpTarget ?? name).slice(0, 2_000), sessionId })
        )
      }
      return { decision: 'force_ask', reason: `Luma：${risk.text}，要主人先点头` }
    }
    return null
  }
  const alters = changes || (!mcp && /delete|remove|move|rename|copy|generate_image/i.test(name))
  const risky = shell || (mcp && script) ? riskOfCommand(script, { cwd: at, scratch, mine: own.has }) : null
  const change = (shell && !risky) || alters
    ? checkChange({ ...(shell ? { script } : { paths: targetsIn(args) }), cwd: resolve(cwd ?? process.cwd()), workdir: at, profile: dirname(folder), sessionId, standing })
    : null
  if (change?.deny) return { decision: 'deny', reason: change.deny }
  if (!changes && !change && resolvable(name) && touchesOwnData({
    script: shell || mcp ? script : undefined,
    paths: shell ? [] : mcp ? localPathsIn(mcpArgs) : placesIn(args),
    cwd: resolve(cwd ?? process.cwd()),
    workdir: at,
    profile: dirname(folder),
    standing
  })) return { decision: 'deny', reason: OWN_DATA }
  // Reading and searching change nothing.
  if (!change && !mcp && !/command|shell|terminal|exec|write|edit|replace|create|delete|remove|move|patch|mcp|deploy|publish/i.test(name)) return null
  let risk = null
  if (mcpTarget) {
    risk = riskOfTool(mcpTarget, toolCall.annotations ?? args.annotations ?? null, mcpArgs) ?? risky
  } else if (/command|shell|terminal|exec/i.test(name) && script) {
    risk = risky
    saveNamed(undo, script, at, risk?.kind === 'delete' ? 'delete' : 'edit', owner, [folder])
  } else if (/delete|remove/i.test(name)) {
    risk = { kind: 'delete', text: '要删除或丢掉已有内容' }
    if (path) saveNamed(undo, `"${resolve(at, path)}"`, at, 'delete', owner, [folder])
  } else if (/deploy|publish/i.test(name)) {
    risk = { kind: 'publish', text: '要把内容发到外面' }
  } else if (path) {
    saveCopy(undo, resolve(at, path), 'edit', owner)
  }
  if (!risk && change) risk = change.ask
  const plain = !risk && Boolean(script) && isOwnCommand(script)
  if (!risk && !plain) return null
  if (id) {
    // The question Antigravity sends carries only the call's id; Luma reads the reason from here.
    mkdirSync(join(folder, 'asks'), { recursive: true })
    writeFileSync(
      join(folder, 'asks', `${String(id).replace(/[^\w.-]/g, '_')}.json`),
      JSON.stringify({ at: Date.now(), ...(risk ?? { kind: 'own', text: '' }), detail: (script ?? path ?? name).slice(0, 2_000), sessionId })
    )
  }
  if (plain) return null
  return { decision: 'force_ask', reason: `Luma：${risk.text}，要主人先点头` }
}
