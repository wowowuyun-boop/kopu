import { dirname } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'

const io = vi.hoisted(() => ({ private: false, hardened: [] as [string, boolean][] }))
vi.mock('../../shared/secure-storage/windows-credential-file-io', () => ({
  readPrivateWindowsCredentialFile: async () => {
    if (!io.private) {
      throw new Error('The Windows credential file permits access by another user.')
    }
    return Buffer.from('login')
  },
  hardenWindowsCredentialPath: async (path: string, directory: boolean) => {
    io.hardened.push([path, directory])
    return (io.private = true)
  }
}))
const { readAntigravityCredentialFile } = await import('./native-file-credentials')

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

it("makes only Kopu's own copy of agy's folder private when other users may read it", async () => {
  vi.spyOn(process, 'platform', 'get').mockReturnValue('win32')
  const file = '/kopu/home/.gemini/antigravity-cli/antigravity-oauth-token'
  vi.stubEnv('LUMA_ROOT', '')
  await expect(readAntigravityCredentialFile(file)).rejects.toThrow('could not be read safely')
  expect(io.hardened).toEqual([])
  vi.stubEnv('LUMA_ROOT', '/kopu')
  expect(await readAntigravityCredentialFile(file)).toBe('login')
  expect(io.hardened).toEqual([
    [dirname(file), true],
    [file, false]
  ])
})
