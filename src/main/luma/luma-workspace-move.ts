// Once, on the first start that knows workspaces: what Bots made in the old folder is copied into the usual one. The
// old folder stays as it was, so cards and lists of before still open what they name.
import { copyFile, mkdir, readdir, rename, rm, stat } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { hashOf } from '../../../luma/guard/guard-core.mjs'
import { filesStore } from './luma-files'
import { madePaths } from './luma-made'
import { createLumaStore, type LumaStore } from './luma-store'
import { makeUsual, oldWorkFolder } from './luma-workspace'

export type OldWorkMoved = { at: number; from: string; to: string; copied: number; kept: number; left: string[] }
type MovedState = { done: OldWorkMoved | null }
let store: LumaStore<MovedState> | null = null
const movedStore = (): LumaStore<MovedState> => (store ??= createLumaStore<MovedState>('work-moved', () => ({ done: null })))

/** Made again by whoever needs them, and large. */
const REMADE = /^(node_modules|\.venv|venv|__pycache__|\.cache)$/i
/** What a Bot worked with rather than what it made, when it lies loose and was never handed over. */
const TOOLS = /\.(js|mjs|cjs|ts|py|ps1|bat|cmd|sh)$|^(package(-lock)?|tsconfig)\.json$|^(yarn\.lock|pnpm-lock\.yaml|desktop\.ini|thumbs\.db)$/i

/** Where it goes without going over anything; null when the very same file is there already. */
async function freePlace(from: string, folder: string): Promise<string | null> {
  const ext = extname(from)
  const stem = basename(from, ext)
  for (let n = 0; ; n += 1) {
    const path = join(folder, n === 0 ? basename(from) : `${stem}（旧${n > 1 ? n : ''}）${ext}`)
    if (!(await stat(path).catch(() => null))) {
      return path
    }
    if (hashOf(path) === hashOf(from)) {
      return null
    }
  }
}

async function place(from: string, folder: string): Promise<boolean> {
  const to = await freePlace(from, folder)
  if (!to) {
    return false
  }
  // Whole or not at all, should Lumako be closed half way.
  const half = join(folder, `.lumako-${process.pid}.half`)
  await copyFile(from, half)
  try {
    await rename(half, to)
  } finally {
    await rm(half, { force: true })
  }
  return true
}

export async function copyWork(
  from: string,
  to: string,
  known: ReadonlySet<string>
): Promise<{ copied: number; kept: number; left: string[] }> {
  const result = { copied: 0, kept: 0, left: [] as string[] }
  const walk = async (source: string, target: string, top: boolean): Promise<void> => {
    for (const entry of await readdir(source, { withFileTypes: true })) {
      const path = join(source, entry.name)
      if (entry.isSymbolicLink()) {
        result.left.push(path)
      } else if (entry.isDirectory()) {
        if (REMADE.test(entry.name)) {
          result.left.push(path)
        } else {
          await mkdir(join(target, entry.name), { recursive: true })
          await walk(path, join(target, entry.name), false)
        }
      } else if (entry.isFile()) {
        if (top && TOOLS.test(entry.name) && !known.has(path.toLowerCase())) {
          result.left.push(path)
        } else if (await place(path, target)) {
          result.copied += 1
        } else {
          result.kept += 1
        }
      }
    }
  }
  await walk(from, to, true)
  return result
}

let moving: Promise<OldWorkMoved | null> | null = null
/** Null when it was done before, or there was nothing. */
export const moveOldWork = (): Promise<OldWorkMoved | null> => (moving ??= move())

async function move(): Promise<OldWorkMoved | null> {
  if ((await movedStore().read()).done) {
    return null
  }
  const from = oldWorkFolder()
  const there = await readdir(from).catch(() => [])
  if (there.length === 0) {
    return null
  }
  const to = await makeUsual()
  if (!to) {
    return null
  }
  const known = new Set([...(await madePaths()), ...(await filesStore().read()).files.map(({ path }) => path)].map((path) => path.toLowerCase()))
  const done: OldWorkMoved = { at: Date.now(), from, to, ...(await copyWork(from, to, known)) }
  await movedStore().update((state) => {
    state.done = done
  })
  console.warn('[luma] earlier work copied', { copied: done.copied, kept: done.kept, left: done.left.length })
  return done
}
