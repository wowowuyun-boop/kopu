// What no owner's setting opens, 「全部权限」 included: other Bots' memories, kept sign-ins, and Lumako's own checks,
// data and proxy. Everything else is the owner's to allow (guard-core.mjs).
import { dirname, resolve } from 'node:path'
import { REMOVES } from './deletes.mjs'
import { calledName, programOf } from './hidden.mjs'
import { binFolder, commandChangesSettings, commandsOf, isAgentSettings, LEAD, OTHERS_MEMORY, OWN_DATA, readsOthersMemory, readsSignIns, realOf, SIGN_IN, spelledOut, tokensOf, touchesOwnData, within, writtenBy } from './guard-core.mjs'

export const OWN_CHECKS = 'Kopu 自己的检查和代理不能关，也不能改，主人给了全部权限也一样。换个不碰它们的办法。'

const ENDS = new Set(['stop-process', 'spps', 'kill', 'taskkill', 'pkill', 'killall', 'tskill'])
const OURS = /\b(?:luma|lumako|kopu|dsh|agy|codex|v2rayn|v2ray|xray|sing-box)(?:\.exe)?\b/i
/** Set, emptied or taken away: where Lumako's programs find its proxy and its checks. */
const KEPT = String.raw`(?:https?_proxy|all_proxy|no_proxy|node_options|node_use_env_proxy|luma_\w+)`
const LOOSENS = new RegExp(
  [
    String.raw`\$env:${KEPT}\s*=`, String.raw`\b(?:set-item|si|remove-item|ri|rm|del|clear-item|cli|new-item|ni)\b[^\n;|]*\benv:\\?${KEPT}\b`,
    String.raw`(?:^|[\s;&|"'(])(?:set|setx|export|unset|env\s+-u)\s+["']?${KEPT}\b`, String.raw`(?:^|[\s;&|])${KEPT}=`,
    String.raw`SetEnvironmentVariable\(\s*['"]${KEPT}['"]`, String.raw`process\.env\.${KEPT}\s*=(?!=)|delete\s+process\.env\.${KEPT}|os\.environ\[['"]${KEPT}['"]\]\s*=(?!=)|os\.environ\.pop\(\s*['"]${KEPT}`,
    String.raw`DefaultWebProxy\s*=\s*\$null`
  ].join('|'),
  'i'
)

/** Whether a command ends Lumako or takes its proxy or checks out of the way. */
export function breaksChecks(script) {
  if (LOOSENS.test(script)) return true
  for (const text of commandsOf(script)) {
    const [first = '', ...args] = tokensOf(text.replace(LEAD, ''))
    const program = programOf(/^\$/.test(first) ? (calledName(script, first) ?? first) : first)
    if ((ENDS.has(program) || (/^(get-process|gps|ps)$/.test(program) && /\b(?:stop-process|spps|kill)\b/i.test(script))) && OURS.test(args.join(' '))) return true
  }
  return /\bwmic\b[^\n]*\bdelete\b|\bInvoke-CimMethod\b[^\n]*\bTerminate\b/i.test(script) && OURS.test(script)
}

/** Lumako's own program folder and the data it keeps for itself: changed by nobody, whatever a larger folder around
 *  them is called. */
function takesOwn(script, paths, workdir, profile) {
  const places = [binFolder(), dirname(profile)].filter(Boolean)
  const ours = (path, around) =>
    [resolve(workdir, path), realOf(resolve(workdir, path))].some((at) => at !== null && places.some((place, index) => (index === 0 && within(place, at)) || (around && within(at, place))))
  if (paths.some((path) => ours(path, false))) return true
  if (script === undefined) return false
  if (writtenBy(script, workdir).some((path) => ours(path, false))) return true
  return commandsOf(spelledOut(script)).some((text) => {
    const [first = '', ...args] = tokensOf(text.replace(LEAD, ''))
    const program = programOf(first)
    // Copied from, it stays as it is; where a copy goes is told by `writtenBy`.
    const takes = REMOVES.has(program) || /^(move-item|move|mv|mi|rename-item|rni|ren|rename|icacls|takeown|attrib|format|rimraf)$/.test(program) || (program === 'robocopy' && /\/(MIR|PURGE|MOVE|MOV)\b/i.test(text))
    return takes && args.some((arg) => !/^-/.test(arg) && arg.length < 400 && !/[<>|"$%\n]/.test(arg) && ours(arg.replace(/[*?].*$/, '') || '.', true))
  })
}

/** Why a step stays closed under 「全部权限」, or null when it may go on. `changes`: it writes to `paths`. */
export function neverAllowed({ script, paths = [], changes = false, cwd, workdir = cwd, profile, standing = null }) {
  const texts = [...paths, ...(script === undefined ? [] : [script])]
  if (readsOthersMemory(texts, workdir, profile)) return OTHERS_MEMORY
  if (readsSignIns(texts, workdir)) return SIGN_IN
  if (script !== undefined && breaksChecks(script)) return OWN_CHECKS
  if (takesOwn(script, changes ? paths : [], workdir, profile)) return OWN_CHECKS
  const home = dirname(profile)
  if (changes && paths.some((path) => within(home, resolve(workdir, path)) && isAgentSettings(path, workdir, profile))) return OWN_CHECKS
  if (script !== undefined && commandChangesSettings(script, workdir, profile, home)) return OWN_CHECKS
  return touchesOwnData({ script, paths, cwd, workdir, profile, standing }) ? OWN_DATA : null
}
