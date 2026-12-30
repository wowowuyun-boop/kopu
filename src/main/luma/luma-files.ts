// Finished files: where each came from, so "改刚才那份" finds it and a library can list it later.
import { copyFile, mkdir, readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, extname, isAbsolute } from 'node:path'
import { LUMA_OWNER, type LumaFile } from '../../shared/luma/luma-contract'
import { besideName, hashOf, saveCopy } from '../../../luma/guard/guard-core.mjs'
import { createLumaStore, lumaFolder, LumaError, type LumaStore } from './luma-store'
import { join } from 'node:path'

type StoredFile = Omit<LumaFile, 'exists' | 'size'> & { hash: string | null }
type FilesState = { nextId: number; files: StoredFile[] }

const KINDS: [LumaFile['kind'], RegExp][] = [
  ['document', /\.(docx?|pdf|txt|md|rtf|odt|pptx?|odp)$/i],
  ['sheet', /\.(xlsx?|csv|tsv|ods)$/i],
  ['image', /\.(png|jpe?g|gif|webp|svg|bmp|heic|tiff?|psd)$/i],
  ['video', /\.(mp4|mov|mkv|webm|avi)$/i],
  ['audio', /\.(mp3|wav|m4a|flac|ogg|aac)$/i],
  ['archive', /\.(zip|7z|rar|tar|gz)$/i],
  ['page', /\.(x?html?|mhtml?)$/i],
  ['code', /\.(ts|tsx|js|jsx|mjs|cjs|py|ps1|sh|cmd|bat|json|ya?ml|toml|css|sql|go|rs|java|c|cpp|h|cs)$/i]
]

export const fileKind = (path: string): LumaFile['kind'] =>
  KINDS.find(([, pattern]) => pattern.test(extname(path)))?.[0] ?? 'other'

let store: LumaStore<FilesState> | null = null
export const filesStore = (): LumaStore<FilesState> =>
  (store ??= createLumaStore<FilesState>('files', () => ({ nextId: 1, files: [] })))

const samePath = (a: string, b: string): boolean =>
  process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b

export type Delivery = { path: string; replaces?: string }
export type Origin = { sessionId: string; botId: string | null; jobId: string | null }

/** Puts each delivered file in place and records it. An original someone changed after `since` is left alone:
 *  the new version goes beside it. */
export async function deliverFiles(
  files: readonly Delivery[],
  origin: Origin,
  since: { at: number; hashes: Record<string, string> },
  undoFolder = join(lumaFolder(), 'undo'),
  records = filesStore()
): Promise<LumaFile[]> {
  const placed: { path: string; replaces?: string; note?: string }[] = []
  for (const file of files) {
    if (!isAbsolute(file.path) || (file.replaces && !isAbsolute(file.replaces))) {
      throw new LumaError('invalid_argument', '文件要写完整路径。')
    }
    const made = await stat(file.path).catch(() => null)
    if (!made?.isFile()) {
      throw new LumaError('file_missing', `找不到要交付的文件：${file.path}`)
    }
    const original = file.replaces && !samePath(file.replaces, file.path) ? file.replaces : undefined
    if (!original) {
      placed.push({ path: file.path })
      continue
    }
    const now = await stat(original).catch(() => null)
    const known = since.hashes[original]
    const changed = now !== null && (known ? hashOf(original) !== known : now.mtimeMs > since.at)
    if (changed) {
      const beside = besideName(original)
      await copyFile(file.path, beside)
      placed.push({
        path: beside,
        replaces: original,
        note: `原文件「${basename(original)}」在开工后被改过，没有覆盖，另存了这一份`
      })
    } else {
      saveCopy(undoFolder, original, 'edit', { sessionId: origin.sessionId, jobId: origin.jobId })
      await mkdir(dirname(original), { recursive: true })
      await copyFile(file.path, original)
      placed.push({ path: original, replaces: original })
    }
  }
  const saved = await records.update((state) =>
    placed.map(({ path, replaces, note }) => {
      const earlier = state.files.filter(
        (entry) => samePath(entry.path, path) || (replaces !== undefined && samePath(entry.path, replaces))
      )
      const hash = hashOf(path)
      const last = earlier.at(-1)
      // The same delivery sent again is not a new version.
      if (last && samePath(last.path, path) && last.jobId === origin.jobId && last.hash === hash) {
        return last
      }
      const record: StoredFile = {
        hash,
        id: `F${state.nextId}`,
        person: LUMA_OWNER,
        name: basename(path),
        kind: fileKind(path),
        path,
        at: Date.now(),
        botId: origin.botId,
        sessionId: origin.sessionId,
        jobId: origin.jobId,
        version: 1 + Math.max(0, ...earlier.map((entry) => entry.version)),
        ...(note ? { note } : {})
      }
      state.nextId += 1
      state.files.push(record)
      return record
    })
  )
  return Promise.all(saved.map(withDisk))
}

async function withDisk({ hash: _hash, ...file }: StoredFile): Promise<LumaFile> {
  const info = await stat(file.path).catch(() => null)
  return { ...file, exists: info?.isFile() === true, size: info?.size ?? null }
}

/** What was delivered in one chat, as delivered: each time it was, with nothing looked up on disk. */
export const deliveredIn = async (sessionId: string): Promise<{ path: string; at: number }[]> =>
  (await filesStore().read()).files.filter((file) => file.sessionId === sessionId).map(({ path, at }) => ({ path, at }))

export async function listFiles(query: {
  sessionId?: string
  botId?: string
  jobId?: string
  query?: string
  limit?: number
}): Promise<LumaFile[]> {
  const words = query.query?.trim().toLowerCase()
  const { files } = await filesStore().read()
  const found = files
    .filter(
      (file) =>
        (!query.sessionId || file.sessionId === query.sessionId) &&
        (!query.botId || file.botId === query.botId) &&
        (!query.jobId || file.jobId === query.jobId) &&
        (!words || file.path.toLowerCase().includes(words))
    )
    .toReversed()
    .slice(0, query.limit ?? 100)
  return Promise.all(found.map(withDisk))
}

const RECENT_MS = 2 * 24 * 60 * 60_000
const MOST_SEEN = 5_000

/** Where files a reply only names were put: the newest of that name in the work folder or the Bot's own, unless
 *  it is old, which would be some other file. Keys are the names as given. */
export async function findMadeNow(
  names: readonly string[],
  botFolder: string,
  now = Date.now(),
  work: readonly string[] = [join(homedir(), 'orca', 'projects', 'Home')]
): Promise<Record<string, string>> {
  const wanted = new Map(names.map((name) => [name.split(/[\\/]/).pop()!.toLowerCase(), name]))
  const found: Record<string, { path: string; at: number }> = {}
  let seen = 0
  const walk = async (folder: string, depth: number): Promise<void> => {
    for (const entry of await readdir(folder, { withFileTypes: true }).catch(() => [])) {
      if ((seen += 1) > MOST_SEEN) {
        return
      }
      const path = join(folder, entry.name)
      if (entry.isDirectory() && depth < 6 && !/^(node_modules|\.git|memory)$/i.test(entry.name)) {
        await walk(path, depth + 1)
      }
      const name = entry.isFile() ? wanted.get(entry.name.toLowerCase()) : undefined
      const at = name === undefined ? 0 : ((await stat(path).catch(() => null))?.mtimeMs ?? 0)
      if (name !== undefined && at > now - RECENT_MS && at > (found[name]?.at ?? 0)) {
        found[name] = { path, at }
      }
    }
  }
  await walk(botFolder, 0)
  for (const folder of work) {
    seen = 0
    await walk(folder, 0)
  }
  return Object.fromEntries(Object.entries(found).map(([name, { path }]) => [name, path]))
}
