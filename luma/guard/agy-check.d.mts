import type { Standing } from './guard-core.mjs'
export function checkAgyCall(
  input: { toolCall?: { id?: string; name?: string; args?: Record<string, unknown> }; cwd?: string },
  options: { folder: string; sessionId?: string | null; scratch?: string[]; standing?: Standing | null }
): { decision: 'force_ask' | 'deny'; reason: string } | null
export function settleAgyCalls(owner: { folder: string; sessionId: string | null }): unknown
export function agyOwn(folder: string, sessionId: string): { has(path: string): boolean }
