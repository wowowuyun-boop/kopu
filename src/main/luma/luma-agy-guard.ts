// Puts Luma's check into Antigravity's own hooks file, beside Orca's entry and anything the owner added.
import { join } from 'node:path'
import {
  isPlainObject,
  readHooksJsonWithRaw
} from '../agent-hooks/installation/configuration/hooks-json-read'
import {
  withHooksJsonPathLock,
  writeHooksJsonAsync
} from '../agent-hooks/installation/configuration/hooks-json-write-async'
import { getAntigravityHookConfigPath } from '../antigravity/hook-command'
import { lumaFolder } from './luma-store'

const BUNDLE = 'luma-guard'
export function agyGuardBundle(bin: string, folder: string): Record<string, unknown> {
  const node = join(bin, 'providers', 'bin', 'node.exe')
  const script = join(bin, 'app', 'guard', 'agy-guard.mjs')
  return {
    PreToolUse: [
      {
        // Every tool: reading is checked too, for other Bots' memories.
        matcher: '*',
        // `call`: cmd /c drops the outer quotes of a line that starts with one.
        hooks: [{ type: 'command', command: `call "${node}" "${script}" "${folder}"`, timeout: 60 }]
      }
    ]
  }
}

export async function installAgyGuard(path = getAntigravityHookConfigPath()): Promise<void> {
  const bin = process.env.LUMA_BIN
  if (!bin) {
    return
  }
  const bundle = agyGuardBundle(bin, lumaFolder())
  await withHooksJsonPathLock(path, async () => {
    const { config, raw } = readHooksJsonWithRaw(path)
    // A file that can't be read is the owner's to mend; the question on each command still stands.
    if (!config) {
      throw new Error('Antigravity hooks.json can not be read')
    }
    const before = Reflect.get(config, BUNDLE)
    if (isPlainObject(before) && JSON.stringify(before) === JSON.stringify(bundle)) {
      return
    }
    await writeHooksJsonAsync(
      path,
      {},
      { serialized: `${JSON.stringify({ ...config, [BUNDLE]: bundle }, null, 2)}\n`, expectedRaw: raw }
    )
  })
}
