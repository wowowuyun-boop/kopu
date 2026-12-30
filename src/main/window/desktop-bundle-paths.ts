import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { resolveMainBundleDir } from '../worker-threads/worker-thread-entry-path'

// This module may land in out/main/chunks; renderer and preload outputs sit beside out/main.
function desktopBundleOutDir(): string {
  return join(resolveMainBundleDir(__dirname), '..')
}

export function desktopRendererHtmlPath(fileName: string): string {
  // The installed program keeps the interface in one archive (luma/distribution/fewer.cjs).
  const archived = join(desktopBundleOutDir(), 'ui.asar', 'renderer', fileName)
  return existsSync(archived) ? archived : join(desktopBundleOutDir(), 'renderer', fileName)
}

export function desktopPreloadPath(): string {
  return join(desktopBundleOutDir(), 'preload', 'index.js')
}
