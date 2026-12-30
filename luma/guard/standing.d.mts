import type { Standing } from './guard-core.mjs'
export function standingOf(sessionId: string | null, port?: number): Promise<Standing | null>
