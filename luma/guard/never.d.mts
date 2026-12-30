import type { Standing } from './guard-core.mjs'
export const OWN_CHECKS: string
export function breaksChecks(script: string): boolean
export function neverAllowed(call: { script?: string; paths?: readonly string[]; changes?: boolean; cwd: string; workdir?: string; profile: string; standing?: Standing | null }): string | null
