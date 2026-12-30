import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { filterWords, pickWithOwnersFolders, startFolder } from './luma-picker'

afterEach(() => vi.unstubAllEnvs())

it('opens where asked, at the folder of a file asked for, or at the owner’s documents', () => {
  vi.stubEnv('LUMA_DOCUMENTS', 'D:\\文档')
  expect(startFolder(tmpdir())).toBe(tmpdir())
  expect(startFolder(join(tmpdir(), 'not-there.txt'))).toBe(tmpdir())
  expect(startFolder('Q:\\gone\\too')).toBe('D:\\文档')
  expect(startFolder(undefined)).toBe('D:\\文档')
})

it('says file types the way Windows takes them', () => {
  expect(filterWords([{ name: '图片|x', extensions: ['png', 'jpg'] }, { name: '全部', extensions: ['*'] }])).toBe('图片 x|*.png;*.jpg|全部|*.*')
  expect(filterWords(undefined)).toBe('')
})

it('leaves it to the usual window where there is no picker', async () => {
  vi.stubEnv('LUMA_MODE', 'public')
  vi.stubEnv('LUMA_BIN', join(tmpdir(), 'no-such-kopu'))
  expect(await pickWithOwnersFolders({ properties: ['openDirectory'] })).toBeNull()
})
