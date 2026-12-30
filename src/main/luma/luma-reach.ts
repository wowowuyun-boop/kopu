// How far a Bot may go unasked, for the page that says so: asks luma-workspace.ts so all three levels
// (「先问我」「工作区内不用问」「全部权限」) are reflected honestly.
import type { Bot } from '../../shared/bot-types'
import type { LumaReach } from '../../shared/luma/book'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { levelOf } from './luma-workspace'

type Known = Pick<Bot, 'id' | 'agent' | 'permissionMode'>
/** Models whose every step Lumako looks at first: dsh-guard, agy-guard, luma-codex-guard, luma-claude-guard. */
const CHECKED: ReadonlySet<string> = new Set(['dsh', 'antigravity', 'codex', 'claude'])

export const reachOf = async (host: Pick<OrcaRuntimeService, 'bots' | 'requireStore'>, bot: Known): Promise<LumaReach> => {
  const level = await levelOf(host, bot)
  return level !== 'all' && !CHECKED.has(bot.agent) ? 'unchecked' : level
}
