// Luma: Orca once kept its own agy this way and stopped (its #51467); people who never installed one need it back.
// It is the build Google's own installer downloads, checked against the sha512 its manifest publishes. Why not that
// installer: it takes whatever is newest unchecked, and `agy install` edits the user's PATH.

import { join } from 'node:path'
import { z } from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { parseCliVersion } from '../../shared/app-lifecycle/identity/app-version'
import { mayDownloadPrograms } from '../luma/luma-downloads'
import { getMainHttpClient } from '../network/http-client'
import type { ManagedAgentCli, ManagedRuntimePin } from '../node-runtime/managed-runtime-release'
import { followLatestRelease } from '../node-runtime/managed-runtime-latest-release'
import { requireRuntimeAnswersVersion } from '../node-runtime/managed-runtime-version-check'
import { runtimeDownloadBytes } from '../node-runtime/runtime-download-size'

const LABEL = 'Antigravity'
const MANIFESTS = 'https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests'
const BUILDS = 'https://storage.googleapis.com/antigravity-public/antigravity-cli/'
const COMMAND = 'agy.exe'
// This copy is updated here; agy's own updater would replace it unchecked.
const AGY_ENV = { AGY_CLI_DISABLE_AUTO_UPDATE: 'true' }

const manifestSchema = lazyZodSchema(() =>
  z.object({
    version: z.string().regex(/^\d+\.\d+\.\d+$/),
    // Parsed, so a `..` segment can't climb out of Google's folder. Google's installer runs a bare exe.
    url: z
      .string()
      .url()
      .refine((url) => {
        const { href, pathname } = new URL(url)
        return href.startsWith(BUILDS) && pathname.endsWith('.exe')
      }),
    sha512: z
      .string()
      .regex(/^[a-f0-9]{128}$/i)
      .transform((hex) => hex.toLowerCase())
  })
)

/** The manifest naming this computer's build. Lumako is made for Windows only. */
export function agyWindowsManifest(
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch
): string | null {
  const cpu = arch === 'x64' ? 'amd64' : arch === 'arm64' ? 'arm64' : null
  return platform === 'win32' && cpu ? `${MANIFESTS}/windows_${cpu}.json` : null
}

export async function latestAgy(manifest: string, signal?: AbortSignal): Promise<ManagedRuntimePin> {
  const response = await getMainHttpClient().fetch(manifest, {
    headers: { Accept: 'application/json' },
    signal
  })
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined)
    throw new Error(`${LABEL} release lookup failed (${response.status})`)
  }
  const { version, url, sha512 } = manifestSchema.parse(await response.json())
  return {
    version,
    url,
    archiveSha512: sha512,
    archiveBytes: await runtimeDownloadBytes(url, LABEL, signal),
    format: 'file',
    executables: [COMMAND]
  }
}

const executable = (folder: string): string => join(folder, COMMAND)

export const AGY_MANAGED_CLI: ManagedAgentCli = {
  runtime: {
    label: LABEL,
    // Not `agy` or `antigravity`: Orca deletes those two at every start (removeRetiredAgyCopies).
    root: (dataDirectory) => join(dataDirectory, 'agent-runtimes', 'agy-cli'),
    ...followLatestRelease(async (signal) => {
      const manifest = agyWindowsManifest()
      return manifest ? latestAgy(manifest, signal) : null
    }),
    validate: (folder, pin, signal) =>
      requireRuntimeAnswersVersion(
        executable(folder),
        LABEL,
        pin.version,
        (answered) => parseCliVersion(answered) === pin.version,
        signal,
        AGY_ENV
      )
  },
  available: () => mayDownloadPrograms() && agyWindowsManifest() !== null,
  executable
}
