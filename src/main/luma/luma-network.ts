import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { NetworkView } from '../../shared/luma/diagnostics'
import { writeOwnerOnlyFileDurable } from '../filesystem/owner-only-durable-file-write'
import { LumaError } from './luma-store'

export function validNetwork(value: string): boolean {
  if (value === 'system') return true
  if (!/^http:\/\/[A-Za-z0-9.-]+:\d{1,5}$/.test(value)) return false
  try {
    const url = new URL(value)
    return !!url.hostname && url.port !== '0'
  } catch {
    return false
  }
}

/** Put there by the package's own start file: quits, and its launcher opens it again on what was chosen. */
type Restarts = { lumakoRestart?: () => void }

export async function network(root: string, value?: string): Promise<NetworkView> {
  if (process.env.LUMA_MODE !== 'public') {
    if (value !== undefined) throw new LumaError('fixed', '当前版本不支持更改代理。')
    return { available: false, value: '' }
  }
  const file = join(root, 'network.txt')
  if (value !== undefined) {
    if (!validNetwork(value)) throw new LumaError('proxy', '请输入 http://主机:端口，不含密码或路径。')
    await writeOwnerOnlyFileDurable(file, value)
    // After the answer has gone back to the window.
    setTimeout(() => (globalThis as Restarts).lumakoRestart?.(), 300)
  }
  const saved = existsSync(file) ? readFileSync(file, 'utf8').trim() : ''
  return { available: true, value: !saved || saved === 'direct' ? 'system' : saved }
}
