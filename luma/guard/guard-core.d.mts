export type SavedRow = {
  id: string
  at: number
  path: string
  change: 'edit' | 'create' | 'delete' | 'restore'
  blob: string | null
  reason?: string
  sessionId?: string | null
  jobId?: string | null
}
type Owner = { sessionId?: string | null; jobId?: string | null }
/** What the owner allows a Bot now. `loose`: nothing but this check stops its agent. */
export type Standing = { level: 'ask' | 'work' | 'all'; workspace: string | null; loose?: boolean; public?: boolean }
export function inWorkspace(standing: Standing, path: string, profile: string): boolean
export const MAX_COPY_BYTES: number
export function hashOf(path: string): string | null
export function saveCopy(folder: string, path: string, change: SavedRow['change'], owner?: Owner): SavedRow
export function inside(folder: string, path: string): boolean
export function riskOfCommand(
  script: string,
  options?: { cwd?: string; scratch?: string[]; mine?: (path: string) => boolean }
): { kind: 'delete' | 'publish' | 'pay' | 'unknown' | 'system'; text: string } | null
export function isMcpToolCall(name: string, exec?: Record<string, unknown> | null): boolean
export function mcpToolTarget(name: string, args?: Record<string, unknown>): string
export type ToolRisk = {
  kind: 'delete' | 'publish' | 'pay' | 'unknown' | 'system'
  text: string
  alwaysAsk?: true
}
export function riskOfTool(
  name: string,
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean } | null,
  args?: unknown
): ToolRisk | null
export function filesUnder(path: string): string[] | null
export function pathsNamed(script: string, cwd: string): string[]
export function saveNamed(folder: string, script: string, cwd: string, change: SavedRow['change'], owner?: Owner, skip?: string[]): SavedRow[]
export function besideName(path: string, now?: Date): string
export function readsOthersMemory(texts: readonly string[], cwd: string, profile: string): boolean
export const OTHERS_MEMORY: string
export function isOwnCommand(script: string, options?: { powershell?: boolean }): boolean
export function touchesOwnData(call: { script?: string; paths?: readonly string[]; cwd: string; workdir?: string; profile: string; standing?: Standing | null }): boolean
export function looksInNoDesktop(texts: readonly string[]): boolean
export const NO_DESKTOP: string
export function readsSignIns(texts: readonly string[], cwd: string): boolean
export function writesSoul(call: { script?: string; path?: string | null; patch?: string }): boolean
export const SIGN_IN: string
export const SOUL_CLOSED: string
export const OWN_DATA: string
export type GuardAsk = { kind: 'delete' | 'publish' | 'pay' | 'unknown' | 'system' | 'look'; text: string; place?: string; change?: true }
export function checkChange(call: { paths?: readonly string[]; script?: string; cwd: string; workdir?: string; profile: string; sessionId?: string | null; standing?: Standing | null }): { deny: string; ask?: undefined } | { ask: GuardAsk; deny?: undefined } | null
export function commandsOf(script: string): string[]
export function tokensOf(text: string): string[]
export function changesNothing(script: string): boolean
export function changesOutside(call: { paths?: readonly string[]; script?: string; cwd: string; workdir?: string; profile: string; sessionId?: string | null; standing?: Standing | null }): string | null
export function changeRefused(place: string, profile: string, sessionId: string | null): boolean
export function isAgentSettings(path: string, cwd: string, profile: string): boolean
export function realOf(path: string): string | null
