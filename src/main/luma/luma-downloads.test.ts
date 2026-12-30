import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ManagedRuntimeOperation } from '../../shared/agent-launch/installation/managed-runtime-install'
import { AGY_MANAGED_CLI } from '../antigravity/agy-managed-runtime'
import { clean } from './luma-diagnostics'
import { mayDownloadPrograms, noteDownload, requireDownloads } from './luma-downloads'

afterEach(() => vi.unstubAllEnvs())

describe('who may fetch a program', () => {
  it.each(['user', 'test', 'parallel'])('never the copy that brings its own along (%s)', (mode) => {
    vi.stubEnv('LUMA_MODE', mode)
    expect(mayDownloadPrograms()).toBe(false)
    expect(AGY_MANAGED_CLI.available()).toBe(false)
    expect(requireDownloads).toThrow('无需下载')
  })
  it('the package for others', () => {
    vi.stubEnv('LUMA_MODE', 'public')
    expect(mayDownloadPrograms()).toBe(true)
    expect(requireDownloads).not.toThrow()
  })
})

describe('the line in the log', () => {
  function download(): { step: (operation: Partial<ManagedRuntimeOperation>) => Promise<void>; installation: Parameters<typeof noteDownload>[1] } {
    const heard = new Set<() => void>()
    let operation = { id: '', phase: 'downloading' } as ManagedRuntimeOperation
    return {
      step: async (next) => {
        operation = { ...operation, ...next }
        heard.forEach((listener) => listener())
        await Promise.resolve()
        await Promise.resolve()
      },
      installation: {
        status: async () => ({ operation }),
        subscribe: (listener) => {
          heard.add(listener)
          return () => heard.delete(listener)
        }
      }
    }
  }
  it('says which, how it went and how long, once, however often it was pressed', async () => {
    const log = vi.fn()
    const { step, installation } = download()
    noteDownload('codex', installation, { id: 'a' }, log)
    noteDownload('codex', installation, { id: 'a' }, log)
    await step({ id: 'a', phase: 'extracting' })
    expect(log).not.toHaveBeenCalled()
    await step({ phase: 'failed', error: 'https://example.com/x C:\\Users\\a' })
    await step({ phase: 'failed' })
    expect(log).toHaveBeenCalledTimes(1)
    const [event, fields] = log.mock.calls[0]!
    expect(clean({ ...fields, event, at: 1 })).toEqual({ at: 1, event: 'download', provider: 'codex', state: 'failed', ms: expect.any(Number) })
  })
  it('ends when another download takes its place', async () => {
    const log = vi.fn()
    const { step, installation } = download()
    noteDownload('antigravity', installation, { id: 'b' }, log)
    await step({ id: 'c' })
    expect(log.mock.calls[0]![1]).toMatchObject({ provider: 'antigravity', state: 'unknown' })
  })
})
