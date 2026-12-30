import { join } from 'node:path'

/** Luma's own CLI launcher; children must never fall through to another Orca install on PATH. */
export function lumaCliLauncherPath(env: NodeJS.ProcessEnv = process.env): string | null {
  return env.LUMA_MODE && env.LUMA_BIN ? join(env.LUMA_BIN, 'bin', 'orca.exe') : null
}
