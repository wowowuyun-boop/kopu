// Copies of the owner's Luma data, taken by themselves and kept outside the profile. Sign-ins and keys never go in.
import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { copyFile, link, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join, posix } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { LumaBackup } from '../../shared/luma/luma-contract'
import { LumaError } from './luma-store'

const KEEP = { auto: 7, manual: 5, 'before-restore': 3 } as const
const MAX_FILE_BYTES = 200 * 1024 * 1024
const SECRET_FILE = /credential|\.claude\.json$|\.key$|keypair|auth\.json|token|cookie|login data|local state|\.pem$|\.env$/i
const SKIP_FOLDER = /^(node_modules|\.owner-only-staging|asks|undo|Cache|\.tmp|\.claude-kopu)$/i
const SECRET_FIELD = /(api_?key|token|secret|password|cookie|credential|authorization)$/i

/** What a backup holds, as units a restore puts back whole. `*` is one folder level. */
const UNITS = [
  'profile/bots',
  'profile/bot-memory-history',
  'profile/agent-session-attachments',
  'profile/agy-sessions',
  'profile/luma/tally.json',
  'profile/luma/notebook.json',
  'profile/luma/private.json',
  'profile/luma/jobs.json',
  'profile/luma/files.json',
  'profile/luma/cards.json',
  'profile/luma/pages.json',
  'profile/luma/book.json',
  'profile/luma/made-bots.json',
  'profile/luma/bot-offers.json',
  'profile/luma/connect-cards.json',
  'profile/orca-profile-index.json',
  'profile/bot-look-around.json',
  'profile/bot-items.sqlite',
  'profile/bot-work.sqlite',
  'profile/agent-session-domain.db',
  'profile/orchestration.db',
  'profile/profiles/*/profile-state.db',
  'profile/profiles/*/window-list.json',
  'profile/profiles/*/active-view.json',
  'home/.dsh/sessions',
  'home/.dsh/storages',
  'home/.codex/sessions',
  'home/orca/projects'
]

type Entry = { path: string; bytes: number; sha256: string }
/** The usual workspace lies outside Lumako's own data, among the owner's files: kept apart, as putting one back must
 *  never go over what is there (restore.cjs). Folders the owner picked are theirs to back up. */
type WorkCopy = { from: string; entries: Entry[]; skipped: string[] }
const WORK = 'workspace'
const MOST_WORK_BYTES = 1024 * 1024 * 1024
type Manifest = LumaBackup & { workspace?: WorkCopy } & { units: string[]; entries: { path: string; bytes: number; sha256: string }[]; skipped: string[] }

const backupsFolder = (root: string): string => join(root, 'backups')

async function expand(root: string, unit: string): Promise<string[]> {
  const star = unit.indexOf('*')
  if (star === -1) {
    return (await stat(join(root, unit)).catch(() => null)) ? [unit] : []
  }
  const parent = unit.slice(0, star - 1)
  const names = await readdir(join(root, parent)).catch(() => [])
  const found = await Promise.all(names.map((name) => expand(root, `${parent}/${name}${unit.slice(star + 1)}`)))
  return found.flat()
}

async function filesOf(root: string, path: string, skipped: string[]): Promise<string[]> {
  const info = await stat(join(root, path))
  if (!info.isDirectory()) {
    if (SECRET_FILE.test(posix.basename(path)) || info.size > MAX_FILE_BYTES) {
      skipped.push(path)
      return []
    }
    return [path]
  }
  const entries = await readdir(join(root, path), { withFileTypes: true })
  const found = await Promise.all(
    entries
      .filter((entry) => !entry.isSymbolicLink() && !(entry.isDirectory() && SKIP_FOLDER.test(entry.name)))
      .map((entry) => filesOf(root, `${path}/${entry.name}`, skipped))
  )
  return found.flat()
}

const isDatabase = async (path: string): Promise<boolean> =>
  /\.(db|sqlite)$/i.test(path) && (await stat(path)).size > 0

/** A database as one consistent file, though others are writing it. */
function copyDatabase(from: string, to: string): void {
  const source = new DatabaseSync(from, { readOnly: true })
  try {
    source.exec('PRAGMA busy_timeout = 5000')
    source.exec(`VACUUM INTO '${to.replaceAll("'", "''")}'`)
  } finally {
    source.close()
  }
}

function blankSecrets(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(blankSecrets)
  }
  if (!value || typeof value !== 'object') {
    return value
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [
      key,
      typeof entry === 'string' && SECRET_FIELD.test(key) ? '' : blankSecrets(entry)
    ])
  )
}

/** Settings hold a few pasted keys; the copy keeps the fields and drops what is in them. */
export function scrubProfileState(path: string): void {
  const db = new DatabaseSync(path)
  try {
    for (const table of ['profile_state_documents', 'profile_state_document_parts']) {
      const rows = db.prepare(`SELECT rowid AS id, payload FROM ${table}`).all()
      for (const row of rows) {
        const payload = String(row.payload)
        const clean = JSON.stringify(blankSecrets(JSON.parse(payload)))
        if (clean !== payload && clean !== JSON.stringify(JSON.parse(payload))) {
          db.prepare(`UPDATE ${table} SET payload = ?, content_hash = ? WHERE rowid = ?`).run(
            clean,
            createHash('sha256').update(clean).digest('hex'),
            Number(row.id)
          )
        }
      }
    }
    // Overwritten pages would still hold the old text.
    db.exec('VACUUM')
  } finally {
    db.close()
  }
}

async function sha256(path: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) {
    hash.update(chunk as Buffer)
  }
  return hash.digest('hex')
}

let running: Promise<LumaBackup> | null = null

export function runBackup(root: string, reason: 'auto' | 'manual' = 'manual', now = new Date(), workspace: string | null = null): Promise<LumaBackup> {
  running ??= backUp(root, reason, now, workspace).finally(() => {
    running = null
  })
  return running
}

/** The newest first, until there is too much; what the last backup already holds is shared with it, not doubled. */
async function copyWork(root: string, from: string, partial: string): Promise<WorkCopy> {
  const skipped: string[] = []
  const paths = (await filesOf(from, '.', skipped)).map((path) => path.replace(/^\.\//, ''))
  const found = await Promise.all(paths.map(async (path) => ({ path, info: await stat(join(from, path)).catch(() => null) })))
  const last = (await listBackups(root))[0]
  const entries: Entry[] = []
  let total = 0
  for (const { path, info } of found.toSorted((a, b) => (b.info?.mtimeMs ?? 0) - (a.info?.mtimeMs ?? 0))) {
    if (!info || total + info.size > MOST_WORK_BYTES) {
      skipped.push(path)
      continue
    }
    const to = join(partial, WORK, path)
    await mkdir(dirname(to), { recursive: true })
    const before = last && join(backupsFolder(root), last.id, WORK, path)
    const same = before ? await stat(before).catch(() => null) : null
    try {
      if (before && same?.size === info.size && Math.abs(same.mtimeMs - info.mtimeMs) < 2) {
        await link(before, to).catch(() => copyFile(before, to))
      } else {
        await copyFile(join(from, path), to)
      }
    } catch {
      skipped.push(path)
      continue
    }
    total += info.size
    entries.push({ path, bytes: info.size, sha256: await sha256(to) })
  }
  return { from, entries, skipped }
}

async function backUp(root: string, reason: 'auto' | 'manual', now: Date, workspace: string | null): Promise<LumaBackup> {
  const two = (value: number): string => String(value).padStart(2, '0')
  const id = `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}-${reason}`
  const partial = join(backupsFolder(root), `.partial-${randomUUID().slice(0, 8)}`)
  const skipped: string[] = []
  const entries: Manifest['entries'] = []
  try {
    const units = (await Promise.all(UNITS.map((unit) => expand(root, unit)))).flat()
    for (const unit of units) {
      for (const path of await filesOf(root, unit, skipped)) {
        const from = join(root, path)
        const to = join(partial, path)
        await mkdir(dirname(to), { recursive: true })
        try {
          if (await isDatabase(from)) {
            copyDatabase(from, to)
            if (path.endsWith('/profile-state.db')) {
              scrubProfileState(to)
            }
          } else {
            await copyFile(from, to)
          }
        } catch (error) {
          // A file deleted or locked meanwhile is named, never silently missing. A database is never optional.
          if (UNITS.some((pattern) => /\.(db|sqlite)$/.test(pattern) && path.endsWith(posix.basename(pattern)))) {
            throw error
          }
          skipped.push(path)
          continue
        }
        entries.push({ path, bytes: (await stat(to)).size, sha256: await sha256(to) })
      }
    }
    const work = workspace && (await stat(workspace).catch(() => null))?.isDirectory() ? await copyWork(root, workspace, partial) : null
    const all = [...entries, ...(work?.entries ?? [])]
    const manifest: Manifest = {
      id,
      at: now.getTime(),
      reason,
      bytes: all.reduce((sum, entry) => sum + entry.bytes, 0),
      files: all.length,
      ...(work ? { workspace: work } : {}),
      units,
      entries,
      skipped
    }
    await writeFile(join(partial, 'manifest.json'), JSON.stringify(manifest, null, 1))
    await rename(partial, join(backupsFolder(root), id))
    await prune(root)
    return summary(manifest)
  } catch (error) {
    await rm(partial, { recursive: true, force: true })
    throw error
  }
}

const summary = ({ id, at, bytes, files, reason }: Manifest): LumaBackup => ({ id, at, bytes, files, reason })

export async function listBackups(root: string): Promise<LumaBackup[]> {
  const names = await readdir(backupsFolder(root)).catch(() => [])
  const found = await Promise.all(
    names
      .filter((name) => !name.startsWith('.'))
      .map(async (name) => {
        try {
          // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Written only by backUp and the restore script.
          return summary(JSON.parse(await readFile(join(backupsFolder(root), name, 'manifest.json'), 'utf8')) as Manifest)
        } catch {
          return null
        }
      })
  )
  return found.filter((backup) => backup !== null).toSorted((a, b) => b.at - a.at)
}

async function prune(root: string): Promise<void> {
  const backups = await listBackups(root)
  for (const [reason, keep] of Object.entries(KEEP)) {
    for (const old of backups.filter((backup) => backup.reason === reason).slice(keep)) {
      await rm(join(backupsFolder(root), old.id), { recursive: true, force: true })
    }
  }
}

/** Restoring needs every file closed, so the next start does it, before anything opens. */
export async function planRestore(root: string, id: string): Promise<void> {
  if (!(await listBackups(root)).some((backup) => backup.id === id)) {
    throw new LumaError('backup_not_found', '未找到备份，请选择其他备份。')
  }
  await writeFile(join(root, 'restore.json'), JSON.stringify({ id }))
}

const EVERY_MS = 12 * 60 * 60_000

export function scheduleBackups(root: string, workspace: () => Promise<string | null> = () => Promise.resolve(null)): void {
  const check = async (): Promise<void> => {
    const last = (await listBackups(root)).find((backup) => backup.reason === 'auto')
    if (!last || Date.now() - last.at >= EVERY_MS) {
      await runBackup(root, 'auto', new Date(), await workspace())
    }
  }
  const safely = (): void => {
    void check().catch((error: unknown) => console.warn('[luma] backup failed', error))
  }
  setTimeout(safely, 2 * 60_000).unref()
  setInterval(safely, 60 * 60_000).unref()
}
