import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { programsIn } from './luma-programs'

it('finds only programs, only new ones, and not a library’s', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'luma-programs-'))
  mkdirSync(join(folder, '工具', '源文件'), { recursive: true })
  mkdirSync(join(folder, 'node_modules', 'x'), { recursive: true })
  writeFileSync(join(folder, '工具', '改名.exe'), '')
  writeFileSync(join(folder, '工具', '说明.txt'), '')
  writeFileSync(join(folder, 'node_modules', 'x', 'y.exe'), '')
  expect((await programsIn(folder, 0)).map(({ path }) => path)).toEqual([join(folder, '工具', '改名.exe')])
  expect(await programsIn(folder, Date.now() + 60_000)).toEqual([])
  expect(await programsIn(join(folder, '没有'), 0)).toEqual([])
  rmSync(folder, { recursive: true })
})
