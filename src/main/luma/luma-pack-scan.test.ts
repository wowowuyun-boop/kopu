// What stops a package that has something of the owner's in it.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'

type Words = { username: string; words: string[] }
const { scan } = createRequire(__filename)(resolve(__dirname, '../../../luma/distribution/scan.cjs')) as { scan: (folder: string, words: Words) => { found: string[]; files: number } }
const words: Words = { username: 'zhangsan', words: ['C:\\Users\\zhangsan', 'zhang.san@example.com', 'LumaData-user'] }
let folder = ''
beforeEach(() => void (folder = mkdtempSync(join(tmpdir(), 'luma-scan-'))))
afterEach(() => rmSync(folder, { recursive: true, force: true }))
const put = (name: string, data: string | Buffer): void => {
  mkdirSync(join(folder, name, '..'), { recursive: true })
  writeFileSync(join(folder, name), data)
}

it('lets a clean one through', () => {
  put('engine/app/out/main/index.js', "const home = 'C:\\\\Users\\\\name\\\\x'; const hint = 'sk-...'")
  put('engine/Luma.exe', Buffer.from('MZ\0\0plain'))
  expect(scan(folder, words)).toMatchObject({ found: [], files: 2 })
})

it.each([
  ['a.js', 'mail zhang.san@example.com'],
  ['a.js', 'at C:\\Users\\zhangsan\\x'],
  ['a.js', '"C:\\\\Users\\\\zhangsan\\\\x"'],
  ['a.js', 'file:///C:/Users/lisi-pc/AppData/x'],
  ['a.js', `key ${['sk', 'a1b2c3d4e5f60718293a4b5c6d7e'].join('-')}`],
  ['deep/b.txt', `${['AIza', 'x'.repeat(35)].join('')}`],
  ['c.exe', Buffer.from('MZ\0\0C:\\Users\\zhangsan\\', 'utf16le')],
  ['.env', 'A=1'],
  ['home/.credentials.yaml', 'x'],
  ['data/chat.sqlite', 'x'],
  ['proxy.json', '{}'],
  ['x.log', 'x']
])('stops at %s', (name, data) => {
  put(name, data)
  const { found } = scan(folder, words)
  expect(found).toHaveLength(1)
  expect(found[0]).toContain(name)
  // The report itself gives nothing away.
  expect(found[0]).not.toMatch(/zhang|sk-a1/)
})
