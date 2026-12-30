// "改回去": puts back the copies kept before a change. Each restore keeps the current file first, so it can be undone too.
import { copyFile, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { LumaSavedCopy } from '../../shared/luma/luma-contract'
import { hashOf, saveCopy, type SavedRow } from '../../../luma/guard/guard-core.mjs'
import { lumaFolder, LumaError } from './luma-store'

const KEEP_MS = 30 * 24 * 60 * 60_000
const KEEP_BYTES = 2 * 1024 * 1024 * 1024
const undoFolder = (): string => join(lumaFolder(), 'undo')

export async function savedRows(folder = undoFolder()): Promise<SavedRow[]> {
  const text = await readFile(join(folder, 'index.jsonl'), 'utf8').catch(() => '')
  return text.split('\n').flatMap((line) => {
    try {
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rows are written only by the guard's saveCopy.
      return line ? [JSON.parse(line) as SavedRow] : []
    } catch {
      return []
    }
  })
}

const canRestore = (row: SavedRow): boolean => row.blob !== null || row.change === 'create'

export async function listSaved(
  query: { sessions?: ReadonlySet<string>; path?: string; limit?: number },
  folder = undoFolder()
): Promise<LumaSavedCopy[]> {
  const rows = (await savedRows(folder)).filter(
    (row) =>
      (!query.sessions || (row.sessionId != null && query.sessions.has(row.sessionId))) &&
      (!query.path || row.path.toLowerCase() === query.path.toLowerCase())
  )
  return rows
    .toReversed()
    .slice(0, query.limit ?? 100)
    .map((row) => ({
      id: row.id,
      at: row.at,
      path: row.path,
      change: row.change,
      sessionId: row.sessionId ?? null,
      jobId: row.jobId ?? null,
      restorable: canRestore(row),
      ...(row.reason === 'too-large' ? { reason: '文件过大，未备份' } : {})
    }))
}

/** Undoes `rows`: each path goes back to its earliest copy among them. */
export async function restoreRows(rows: readonly SavedRow[], folder = undoFolder()): Promise<string[]> {
  const earliest = new Map<string, SavedRow>()
  for (const row of rows) {
    const held = earliest.get(row.path)
    if (canRestore(row) && (!held || row.at < held.at)) {
      earliest.set(row.path, row)
    }
  }
  if (earliest.size === 0) {
    throw new LumaError('nothing_to_restore', '没有可恢复的内容。')
  }
  const done: string[] = []
  for (const [path, row] of earliest) {
    if (row.blob === null ? hashOf(path) === null : hashOf(path) === row.blob) {
      continue
    }
    saveCopy(folder, path, 'restore', { sessionId: row.sessionId, jobId: row.jobId })
    if (row.blob === null) {
      // It didn't exist before; its content stays in the copy just kept.
      await rm(path, { force: true })
    } else {
      await mkdir(dirname(path), { recursive: true })
      const staged = `${path}.luma-restore`
      await copyFile(join(folder, 'blobs', row.blob), staged)
      await rename(staged, path)
    }
    done.push(path)
  }
  return done
}

/** Drops copies older than 30 days, then the oldest beyond 2 GB. */
export async function pruneSaved(folder = undoFolder(), now = Date.now(), maxBytes = KEEP_BYTES): Promise<void> {
  const rows = (await savedRows(folder)).filter((row) => now - row.at < KEEP_MS)
  const kept: SavedRow[] = []
  const blobs = new Set<string>()
  let bytes = 0
  for (const row of rows.toReversed()) {
    if (row.blob && !blobs.has(row.blob)) {
      bytes += (await stat(join(folder, 'blobs', row.blob)).catch(() => null))?.size ?? 0
      if (bytes > maxBytes) {
        break
      }
      blobs.add(row.blob)
    }
    kept.unshift(row)
  }
  const names = await readdir(join(folder, 'blobs')).catch(() => [])
  if (names.length === 0) {
    return
  }
  await writeFile(join(folder, 'index.jsonl.next'), kept.map((row) => `${JSON.stringify(row)}\n`).join(''))
  await rename(join(folder, 'index.jsonl.next'), join(folder, 'index.jsonl'))
  for (const name of names) {
    if (!blobs.has(name)) {
      await rm(join(folder, 'blobs', name), { force: true })
    }
  }
}
