// A program a sandboxed Bot builds carries the sandbox's low trust with it: the owner can open it, but Windows then
// refuses it every file outside the Bot's own folders. What a Bot made for the owner to open gets ordinary trust.
import { execFile } from 'node:child_process'
import { readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const DEPTH = 6
const MOST = 5_000
const SKIPPED = /^(node_modules|\.git|\.venv|venv)$/i
const NEW_MS = 24 * 60 * 60_000
/** By path and time written, so each build is looked at once. */
const done = new Set<string>()

export async function programsIn(folder: string, since: number): Promise<{ path: string; at: number }[]> {
  const found: { path: string; at: number }[] = []
  let seen = 0
  const walk = async (at: string, depth: number): Promise<void> => {
    for (const entry of await readdir(at, { withFileTypes: true }).catch(() => [])) {
      if ((seen += 1) > MOST) {
        return
      }
      const path = join(at, entry.name)
      if (entry.isDirectory() && depth < DEPTH && !SKIPPED.test(entry.name)) {
        await walk(path, depth + 1)
      } else if (entry.isFile() && /\.(exe|com|scr|msi|bat|cmd|hta|lnk)$/i.test(entry.name)) {
        const info = await stat(path).catch(() => null)
        if (info && info.mtimeMs >= since) {
          found.push({ path, at: info.mtimeMs })
        }
      }
    }
  }
  await walk(folder, 0)
  return found
}

/** Gives programs newly made in the work folder, or in `also`, the trust any program the owner saves would have. */
export async function trustPrograms(also: readonly string[] = [], now = Date.now()): Promise<string[]> {
  if (process.platform !== 'win32' || !process.env.LUMA_ROOT) {
    return []
  }
  const folders = [join(homedir(), 'orca', 'projects', 'Home'), ...also]
  const found = (await Promise.all(folders.map((folder) => programsIn(folder, now - NEW_MS)))).flat()
  const fresh = found.filter(({ path, at }) => !done.has(`${path}|${at}`))
  const freed: string[] = []
  for (const { path, at } of fresh) {
    try {
      await run(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'icacls.exe'), [path, '/setintegritylevel', 'M'], { windowsHide: true })
      done.add(`${path}|${at}`)
      freed.push(path)
    } catch (error) {
      console.warn('[luma] a new program kept its low trust', error)
    }
  }
  return freed
}
