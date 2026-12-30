import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { mainBotOf } from './luma-about'
import { shortBrief } from './luma-job-spec'
import { INSIDE_WORDS } from './luma-jobs'
import { replaceKey, savedKeys } from './luma-keys'

const OLD = `sk-${'a'.repeat(32)}`
const NEW = `sk-${'b'.repeat(32)}`
let home: string
beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'luma-keys-'))
})
afterEach(() => rm(home, { recursive: true, force: true }))
const file = (): string => join(home, '.dsh', '.credentials.yaml')

it('puts a first key in and never gives it back', async () => {
  expect(await savedKeys(home)).toEqual([{ provider: 'deepseek', saved: false }])
  expect(JSON.stringify(await replaceKey(home, ` ${OLD}\n`))).not.toContain('aaaa')
  expect(await readFile(file(), 'utf8')).toBe(`version: 1\nrefs:\n  DEEPSEEK_API_KEY: ${OLD}\n`)
})

it('replaces only that key, and leaves the old one when the new one is no key', async () => {
  await mkdir(join(home, '.dsh'))
  await writeFile(file(), `version: 1\n\nrefs:\n  OTHER: keep # note\n  DEEPSEEK_API_KEY: ${OLD}\n`)
  const refusal: unknown = await replaceKey(home, 'sk-短').catch((error: unknown) => error)
  expect(String(refusal)).toContain('密钥格式错误')
  expect(await readFile(file(), 'utf8')).toContain(OLD)
  await replaceKey(home, NEW)
  const text = await readFile(file(), 'utf8')
  expect(text).toContain('OTHER: keep # note')
  expect(text).toContain(NEW)
  expect(text).not.toContain(OLD)
})

it('saves nothing when the check refuses the key', async () => {
  await replaceKey(home, OLD)
  await expect(replaceKey(home, NEW, () => Promise.reject(new Error('no')))).rejects.toThrow('no')
  expect(await readFile(file(), 'utf8')).toContain(OLD)
  await replaceKey(home, NEW, async () => {})
  expect(await readFile(file(), 'utf8')).toContain(NEW)
})

it('leaves a broken key file alone and does not quote it', async () => {
  await mkdir(join(home, '.dsh'))
  await writeFile(file(), `refs: {DEEPSEEK_API_KEY: ${OLD}`)
  const refusal: unknown = await replaceKey(home, NEW).catch((error: unknown) => error)
  expect(String(refusal)).not.toContain('aaaa')
  expect(await readFile(file(), 'utf8')).toContain(OLD)
})

it('shows the owner a short plain requirement, never the worker’s brief', () => {
  expect(shortBrief('按月份分开，只算餐费。')).toBe('按月份分开，只算餐费')
  expect(shortBrief('读 C:\\a\\b.csv 然后汇总')).toBeNull()
  expect(shortBrief('把去年全部收据按月份整理成一张总表并且核对金额')!.length).toBe(20)
})

it('knows words a result should not carry', () => {
  expect(INSIDE_WORDS.test('已用 orca luma recall 查过')).toBe(true)
  expect(INSIDE_WORDS.test('我在 SOUL.md 里补了一句')).toBe(true)
  expect(INSIDE_WORDS.test('合计 77.50 元，存在收据文件夹')).toBe(false)
})

it('takes the first Bot made as the main one', () => {
  expect(mainBotOf([{ id: 'b', createdAt: 2 }, { id: 'a', createdAt: 1 }])).toBe('a')
  expect(mainBotOf([])).toBeNull()
})
