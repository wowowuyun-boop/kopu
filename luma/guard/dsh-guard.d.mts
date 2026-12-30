import type { SavedRow, Standing } from './guard-core.mjs'
type Call = {
  name: string
  callId?: string
  arguments?: Record<string, unknown>
  mcpServer?: string
  source?: string
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean }
}
type Decision = { kind: 'ask' | 'deny'; reason: string } | null
export function createLumaGuard(options: { folder: string; sessionId?: string | null; scratch?: string[] }): {
  before(exec: Call, cwd: string, standing?: Standing | null): Decision
  running(exec: Call): void
  after(exec: Call, cwd: string): void
}
export const inject: string[]
export function apply(ctx: unknown): void
export type { SavedRow }
