// DeepSeek Harness plugin Luma mounts in every chat and worker: copies before changes, the owner's yes
// before deleting, publishing or spending, and no write over a file someone else changed meanwhile.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { madeBook } from './made.mjs'
import { breaksChecks, neverAllowed, OWN_CHECKS } from './never.mjs'
import { CLOCK, ownWork } from './own-work.mjs'
import { standingOf } from './standing.mjs'
import { besideName, checkChange, changesNothing, hashOf, inWorkspace, isMcpToolCall, isOwnCommand, looksInNoDesktop, mcpToolTarget, NO_DESKTOP, inside, OWN_DATA, riskOfCommand, OTHERS_MEMORY, readsOthersMemory, readsSignIns, SIGN_IN, SOUL_CLOSED, writesSoul, riskOfTool, saveCopy, saveNamed, touchesOwnData } from './guard-core.mjs'

const SHELLS = new Set(['pwsh', 'bash', 'terminal_send', 'terminal_open'])
const WRITES = new Set(['write', 'edit', 'str_replace_editor'])

/** The agent's own helpers: in a Bot's chat nobody sees them, nothing reaches them, and the chat stands still. */
const HELPERS = new Set(['subagent', 'workflow'])
const inBotFolder = (cwd, profile) => resolve(cwd).toLowerCase().startsWith(join(profile, 'bots').toLowerCase())
const USE_JOBS = "帮手不这样开：主人看不到，中途也改不了。用 orca luma start --title '…' --brief '…' --task '…' 开一件事，互不依赖的最多同时两件；要你检查或接着用的加 --back，然后马上结束这一轮，它做完会叫你。几分钟能做完的就自己做，不用帮手。"

/** Said the same in src/shared/luma/approval-words.ts, which gives it its own buttons. */
const WORK = '这件事要动手建文件、运行程序'

/** Waiting for a helper, or looking over its shoulder. */
const STANDS_BY = /\b(?:Start-Sleep|sleep|timeout)\b[\s\S]*\borca luma jobs\b|\borca luma jobs\b[\s\S]*\b(?:Start-Sleep|sleep|timeout)\b|\borca (?:agent (?:read|list|wait)|orchestration (?:check|worker-\w+|task-\w+|wait|deny|approve|answer))\b/i
/** Talking to a helper past its job, which the owner then no longer sees. */
const PAST_THE_JOB = /\borca orchestration send\b[\s\S]*--to[\s=]+['"]?(?:dispatch:|structworker|orca_session_id:)/i
const ONLY_BY_JOB = "给帮手加话或改要求只用 orca luma add J几 --text '…'，停用 orca luma stop J几；做完的事要接着改也用 add。它问的权限由主人在卡片上点，你不用管。"
const NO_STANDING_BY = '帮手不用等，也不用盯：它做完、卡住或停下都会叫你，主人在卡片上看得到进展。现在就跟主人说一句在做什么，结束这一轮。'

/** The places a reading or searching tool is pointed at; other words of the call are not paths. */
const placesIn = (args) =>
  Object.entries(args).flatMap(([key, value]) =>
    typeof value === 'string' && value && value.length < 500 && !/\n/.test(value) &&
    (/path|dir|folder|file|root|cwd/i.test(key) || /^([A-Za-z]:[\\/]|\\\\|~)/.test(value)) && !/^https?:/i.test(value)
      ? [value]
      : []
  )

/** Local filesystem paths inside a connected tool's arguments; remote service paths like `/笔记` are ignored. */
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

/** Requirements the owner changed while this agent works, once. */
function takeChange(folder, sessionId) {
  if (!sessionId) return null
  const path = join(folder, 'changes', `${sessionId}.json`)
  try {
    const { text } = JSON.parse(readFileSync(path, 'utf8'))
    rmSync(path)
    return text
  } catch {
    return null
  }
}

// Only literal PowerShell arguments. No expansion, extra flags, redirections or chained commands.
function workspaceCommand(script, standing, profile) {
  if (/[\u2018-\u201f\0]/.test(script)) return null
  const table = /^orca(?:\.exe)? luma table --file '([^'\r\n]+\.(?:xlsx|csv))' --rows '[^']+'$/i.exec(script)
  const read = /^(?:Get-ChildItem|Get-Content|Test-Path) (?:-LiteralPath )?'([^'\r\n]+)'$/i.exec(script)
  const write = /^(?:Set-Content|Add-Content) (?:-LiteralPath )?'([^'\r\n]+)' (?:-Value )?'[^']*'$/i.exec(script)
  const path = (table ?? read ?? write)?.[1]
  if (!path || !/^[a-z]:[\\/]/i.test(path) || /[:*?\[\]]/.test(path.slice(2)) ||
      !inWorkspace(standing, path, profile) || checkChange({ paths: [path], cwd: standing.workspace, profile, standing })) return null
  if (table && existsSync(path)) return null
  return write ? 'work' : 'own'
}

export function createLumaGuard({ folder, sessionId = null, scratch = [tmpdir()] }) {
  const undo = join(folder, 'undo')
  const owner = { sessionId }
  /** Each file as this agent last read or wrote it. */
  const known = new Map()
  const own = ownWork(folder, sessionId)
  const fresh = new Set()
  const made = madeBook(folder, sessionId)
  /** Calls under way: when a command began, or whether a file about to be changed was this agent's own. */
  const calls = new Map()
  /** The file, and the folders that will be made for it. */
  const addFresh = (path) => {
    for (let at = path; !existsSync(at) && dirname(at) !== at; at = dirname(at)) fresh.add(at)
  }
  const pathOf = (exec, cwd) => {
    const named = exec.arguments?.file_path ?? exec.arguments?.path
    return typeof named === 'string' && named ? resolve(cwd, named) : null
  }
  const ask = (exec, risk, detail) => {
    // The chat only learns a call id, so the reason goes beside it for Luma to show.
    if (exec.callId) {
      const asks = join(folder, 'asks')
      mkdirSync(asks, { recursive: true })
      writeFileSync(join(asks, `${String(exec.callId).replace(/[^\w.-]/g, '_')}.json`), JSON.stringify({ at: Date.now(), kind: risk.kind, ...(risk.workspace ? { workspace: risk.workspace } : {}), text: risk.text, detail: detail.slice(0, 2_000), sessionId, ...(risk.place ? { place: risk.place } : {}), ...(risk.change ? { change: true } : {}), ...(risk.alwaysAsk ? { alwaysAsk: true } : {}) }))
    }
    return { kind: 'ask', reason: `Luma: ${risk.text}`, displayReason: { en: risk.text, zh: risk.text } }
  }
  /** Work in the places it has anyway: Luma words the sandbox's own question, and asks it once a turn. */
  const work = (exec, workspace) => ask(exec, { kind: 'work', workspace, text: workspace ? '要在这个聊天里写入当前工作区' : WORK }, '')
  /** Files elsewhere, and what decides how a Bot is asked, are the owner's to change: null when these are neither. */
  const changes = (exec, call, detail, standing) => {
    if (standing?.level === 'all') {
      const never = neverAllowed({ ...call, changes: true, profile: dirname(folder), sessionId, standing })
      return never && { kind: 'deny', reason: never }
    }
    const found = checkChange({ ...call, profile: dirname(folder), sessionId, standing })
    return found && (found.deny ? { kind: 'deny', reason: found.deny } : ask(exec, found.ask, detail))
  }
  return {
    /** `standing`: what the owner allows this Bot now (standing.mjs). `loose`: no sandbox stops the agent, so under
     *  「先问我」 this has to. */
    before(exec, cwd, standing = null) {
      const all = standing?.level === 'all'
      const asksWork = standing?.level === 'ask' && standing.loose === true
      // The worker itself must hear it, not a helper inside it.
      const change = exec.agent?.session?.header?.origin === 'subagent' ? null : takeChange(folder, sessionId)
      if (change) return { kind: 'deny', reason: `【这一步没有执行，先看主人的新话】${change}` }
      if (HELPERS.has(exec.name) && inBotFolder(cwd, dirname(folder))) return { kind: 'deny', reason: USE_JOBS }
      const args = exec.arguments ?? {}
      const texts = Object.values(args).filter((value) => typeof value === 'string')
      if (exec.name !== 'apply_patch' && !(WRITES.has(exec.name) && args.command !== 'view') && readsOthersMemory(texts, cwd, dirname(folder))) {
        return { kind: 'deny', reason: OTHERS_MEMORY }
      }
      const shell = SHELLS.has(exec.name)
      const script = shell ? String(args.command ?? args.input ?? args.text ?? '') : undefined
      if (script && inBotFolder(cwd, dirname(folder)) && STANDS_BY.test(script)) return { kind: 'deny', reason: NO_STANDING_BY }
      if (script && inBotFolder(cwd, dirname(folder)) && PAST_THE_JOB.test(script)) return { kind: 'deny', reason: ONLY_BY_JOB }
      if (script && breaksChecks(script)) return { kind: 'deny', reason: OWN_CHECKS }
      const writes = exec.name === 'apply_patch' || (WRITES.has(exec.name) && args.command !== 'view')
      const target = writes && exec.name !== 'apply_patch' ? pathOf(exec, cwd) : null
      if (target && inside(folder, target)) return { kind: 'deny', reason: OWN_DATA }
      if (!writes && readsSignIns(texts, cwd)) return { kind: 'deny', reason: SIGN_IN }
      if (writesSoul({ script, path: writes ? pathOf(exec, cwd) : null, patch: exec.name === 'apply_patch' ? String(args.patch ?? args.input ?? '') : undefined })) {
        return { kind: 'deny', reason: SOUL_CLOSED }
      }
      const mcp = !shell && !writes && isMcpToolCall(exec.name, exec)
      if (!writes) {
        const mcpArgs = mcp ? unwrapMcpArgs(args) : args
        if (looksInNoDesktop(shell ? [script] : mcp ? localPathsIn(mcpArgs) : placesIn(args))) return { kind: 'deny', reason: NO_DESKTOP }
        const workdir = typeof args.workdir === 'string' ? resolve(cwd, args.workdir) : cwd
        const mcpTarget = mcp ? mcpToolTarget(exec.name, args) : null
        const mcpCommand = mcp ? localCommandIn(mcpArgs) : undefined
        const mcpPaths = mcp ? localPathsIn(mcpArgs) : []
        if (all) {
          const never = neverAllowed({
            script: shell ? script : mcpCommand,
            paths: shell ? [] : mcp ? mcpPaths : placesIn(args),
            cwd,
            workdir,
            profile: dirname(folder),
            standing
          })
          if (never) return { kind: 'deny', reason: never }
          const risk = shell
            ? riskOfCommand(script, { cwd: workdir, scratch, mine: own.has })
            : mcpTarget
              ? riskOfTool(mcpTarget, exec.annotations ?? args.annotations ?? null, mcpArgs)
              : riskOfTool(exec.name, null, args)
          if (shell) saveNamed(undo, script, workdir, risk?.kind === 'delete' ? 'delete' : 'edit', owner, [folder])
          if (risk?.kind === 'pay' || risk?.alwaysAsk) {
            return ask(exec, risk, shell ? script : JSON.stringify(args))
          }
          return null
        }
        if (mcpTarget) {
          const toolRisk = riskOfTool(mcpTarget, exec.annotations ?? args.annotations ?? null, mcpArgs)
          if (toolRisk) return ask(exec, toolRisk, JSON.stringify(args))
          if (mcpCommand) {
            const cmdRisk = riskOfCommand(mcpCommand, { cwd: workdir, scratch, mine: own.has })
            if (cmdRisk) return ask(exec, cmdRisk, mcpCommand)
          }
        }
        const risk = shell && riskOfCommand(script, { cwd: workdir, scratch, mine: own.has })
        const changed = shell && !risk ? changes(exec, { script, cwd, workdir }, script, standing) : null
        if (changed) return changed
        const reach = { script: shell ? script : mcpCommand, paths: shell ? [] : mcp ? mcpPaths : placesIn(args), cwd, workdir, profile: dirname(folder), standing }
        if (touchesOwnData(reach)) return { kind: 'deny', reason: OWN_DATA }
      }
      if (WRITES.has(exec.name) && args.command !== 'view') {
        const path = pathOf(exec, cwd)
        if (!path) return null
        const now = hashOf(path)
        const seen = known.get(path)
        if (now && seen && now !== seen) {
          return { kind: 'deny', reason: `这个文件在你上次读过之后被别人改过，不能覆盖。先重新读它；要保留两份就另存为 ${besideName(path)}，并在交付时说明。` }
        }
        saveCopy(undo, path, 'edit', owner)
        if (!now && !existsSync(path)) addFresh(path)
        calls.set(exec.callId, { wasMine: made.isMine(path), since: Date.now() - CLOCK })
        const elsewhere = changes(exec, { paths: [path], cwd }, path, standing)
        if (elsewhere) return elsewhere
        const asked = work(exec, standing?.public && standing.level === 'ask' && inWorkspace(standing, path, dirname(folder)) ? standing.workspace : undefined)
        return asksWork ? asked : null
      }
      if (exec.name === 'apply_patch') {
        const patch = String(args.patch ?? args.input ?? '')
        const files = [...patch.matchAll(/^\*\*\* (Update|Add|Delete) File: (.+)$/gm)]
        const paths = [...patch.matchAll(/^\*\*\* (?:(?:Update|Add|Delete) File|Move to): (.+)$/gm)].map(([, name]) => resolve(cwd, name.trim()))
        if (paths.some((path) => inside(folder, path))) return { kind: 'deny', reason: OWN_DATA }
        const removes = files.some(([, verb]) => verb === 'Delete')
        for (const [, verb, name] of files) saveCopy(undo, resolve(cwd, name.trim()), verb === 'Delete' ? 'delete' : 'edit', owner)
        calls.set(exec.callId, { since: Date.now() - CLOCK })
        for (const [, verb, name] of files) if (verb === 'Add') addFresh(resolve(cwd, name.trim()))
        if (paths.length === 0) return asksWork ? work(exec) : null
        const elsewhere = changes(exec, { paths, cwd }, paths.join('\n'), standing)
        if (all || elsewhere?.kind === 'deny' || (elsewhere && !removes)) return elsewhere
        if (!removes && standing?.public && standing.level === 'ask' && !/^(?:\*\*\* Move to:|\*\*\* Delete File:)/m.test(patch)) {
          const asked = work(exec, paths.every((path) => inWorkspace(standing, path, dirname(folder))) ? standing.workspace : undefined)
          return asksWork ? asked : null
        }
        if (asksWork && !removes) return work(exec)
        return removes ? ask(exec, { kind: 'delete', text: '要删除文件' }, patch.slice(0, 500)) : null
      }
      if (shell) {
        const at = typeof args.workdir === 'string' ? resolve(cwd, args.workdir) : cwd
        const risk = riskOfCommand(script, { cwd: at, scratch, mine: own.has })
        saveNamed(undo, script, at, risk?.kind === 'delete' ? 'delete' : 'edit', owner, [folder])
        if (!risk) {
          const scoped = exec.name === 'pwsh' && standing?.public && standing.level === 'ask' ? workspaceCommand(script, standing, dirname(folder)) : null
          if (scoped === 'work') {
            const asked = work(exec, standing.workspace)
            return asksWork ? asked : null
          }
          if (scoped === 'own' || (exec.name === 'pwsh' && isOwnCommand(script, { powershell: true }))) ask(exec, { kind: 'own', text: '' }, '')
          else if (asksWork && !changesNothing(script)) return work(exec)
          else if (/danger|full/i.test(String(args.sandbox_permissions ?? ''))) work(exec)
          return null
        }
        return ask(exec, risk, script)
      }
      return null
    },
    running(exec) {
      if (SHELLS.has(exec.name)) {
        own.starts(exec.callId)
        calls.set(exec.callId, { from: Date.now() - CLOCK })
      }
    },
    after(exec, cwd) {
      own.ends(exec.callId)
      for (const path of fresh) {
        if (existsSync(path)) own.wrote(path)
        fresh.delete(path)
      }
      const call = calls.get(exec.callId)
      calls.delete(exec.callId)
      const args = exec.arguments ?? {}
      if (SHELLS.has(exec.name) && call?.from) {
        made.ran(String(args.command ?? args.input ?? args.text ?? ''), typeof args.workdir === 'string' ? resolve(cwd, args.workdir) : cwd, call.from)
      } else if (exec.name === 'apply_patch') {
        for (const [, name] of String(args.patch ?? args.input ?? '').matchAll(/^\*\*\* Add File: (.+)$/gm)) made.wrote(resolve(cwd, name.trim()), true, false, call?.since ?? Infinity)
      }
      if (WRITES.has(exec.name) || exec.name === 'read') {
        const path = pathOf(exec, cwd)
        if (path && call && exec.name !== 'read') made.wrote(path, exec.name === 'write' || args.command === 'create', call.wasMine === true, call.since)
        const now = path && hashOf(path)
        if (now) known.set(path, now)
      }
    }
  }
}

export const inject = ['tools', 'approval', 'sandboxPolicy']

export function apply(ctx) {
  const sessionId = process.env.ORCA_AGENT_SESSION_ID ?? null
  const guard = createLumaGuard({ folder: join(process.env.ORCA_USER_DATA_PATH, 'luma'), sessionId })
  const looseOf = (exec) => {
    try {
      return ctx.sandboxPolicy.resolve({ session: exec.agent?.session }).mode === 'danger-full-access'
    } catch {
      return true
    }
  }
  // Full access starts with every question refused unasked; the owner must get to answer Luma's.
  ctx.on('agent/created', ({ agent: { session } }) => {
    if (session.header.origin === 'subagent') return
    if ((ctx.approval.overrideOf(session) ?? ctx.approval.config.policy) === 'never') {
      session.append('approval/policy', { policy: 'ask' })
    }
  })
  const cwdOf = (exec) => exec.agent?.session?.header?.cwd ?? process.cwd()
  ctx.on('tools/pre-execute', async (exec, next) => {
    const standing = await standingOf(sessionId)
    return guard.before(exec, cwdOf(exec), standing && { ...standing, loose: looseOf(exec) }) ?? (await next())
  })
  ctx.on('tools/execute', async (exec, next) => {
    guard.running(exec)
    return next()
  })
  ctx.on('tools/post-execute', async (exec, _result, next) => {
    const decision = await next()
    guard.after(exec, cwdOf(exec))
    return decision
  })
}
