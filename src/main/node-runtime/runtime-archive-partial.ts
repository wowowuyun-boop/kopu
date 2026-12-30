import { lstat, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { runtimeReleaseId, type ManagedRuntimePin } from './managed-runtime-release'
import type { VerifiedArchive } from './runtime-archive-download'

export type PartialArchive = { bytes: number; etag: string | null }
export const strongTag = /^"[\x21\x23-\x7e]+"$/

export function matchesRange(response: Response, partial: PartialArchive, size?: number): boolean {
  return !!(
    size &&
    partial.bytes &&
    partial.etag &&
    response.status === 206 &&
    response.headers.get('etag') === partial.etag &&
    (response.headers.get('content-encoding') ?? 'identity') === 'identity' &&
    response.headers.get('content-range') === `bytes ${partial.bytes}-${size - 1}/${size}` &&
    (!response.headers.has('content-length') ||
      Number(response.headers.get('content-length')) === size - partial.bytes)
  )
}

// Move the prefix and validator together. Each attempt owns its private staging folder.
export async function restorePartial(
  archive: VerifiedArchive,
  destination: string
): Promise<PartialArchive> {
  const path = archive.partialPath
  const empty = { bytes: 0, etag: null }
  if (!path || !archive.archiveBytes) {
    return empty
  }
  const folder = `${destination}.resume`
  try {
    await rename(path, folder)
    if (!(await lstat(folder)).isDirectory()) {
      return empty
    }
    const data = join(folder, 'data')
    const file = await lstat(data)
    const tag = join(folder, 'etag')
    const metadata = await lstat(tag)
    if (
      !file.isFile() ||
      file.nlink !== 1 ||
      !file.size ||
      file.size >= archive.archiveBytes ||
      !metadata.isFile() ||
      metadata.size > 1024
    ) {
      return empty
    }
    const etag = await readFile(tag, 'utf8')
    if (!strongTag.test(etag)) {
      return empty
    }
    await rename(data, destination)
    return { bytes: file.size, etag }
  } catch {
    return empty
  }
}

export async function savePartial(
  archive: VerifiedArchive,
  destination: string,
  partial: PartialArchive
): Promise<void> {
  if (
    !archive.partialPath ||
    !partial.etag ||
    !partial.bytes ||
    partial.bytes >= (archive.archiveBytes ?? 0)
  ) {
    return
  }
  const folder = `${destination}.save`
  await mkdir(folder)
  await writeFile(join(folder, 'etag'), partial.etag, { flag: 'wx', mode: 0o600 })
  await rename(destination, join(folder, 'data'))
  await rename(folder, archive.partialPath)
}

export function archiveForInstall(
  label: string,
  agent: string,
  pin: ManagedRuntimePin,
  root: string
): VerifiedArchive {
  const digest =
    'archiveSha512' in pin
      ? { archiveSha512: pin.archiveSha512 }
      : { archiveSha256: pin.archiveSha256 }
  return {
    label,
    url: pin.url,
    ...digest,
    maxArchiveBytes: pin.archiveBytes,
    ...(process.env.LUMA_MODE === 'public' &&
      (agent === 'codex' || agent === 'antigravity') && {
        archiveBytes: pin.archiveBytes,
        partialPath: join(root, `.partial-${runtimeReleaseId(pin)}`)
      })
  }
}
