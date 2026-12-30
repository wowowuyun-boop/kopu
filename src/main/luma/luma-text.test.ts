import { expect, it } from 'vitest'
import { lumaText } from './luma-text'

const words = '主人好，一共 306.30 元\r\n第二行'

it('reads Chinese text as any Windows program saves it', () => {
  const wide = Buffer.from(words, 'utf16le')
  expect(lumaText(Buffer.from(words))).toBe(words)
  expect(lumaText(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(words)]))).toBe(words)
  expect(lumaText(Buffer.concat([Buffer.from([0xff, 0xfe]), wide]))).toBe(words)
  expect(lumaText(Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(wide).swap16()]))).toBe(words)
  expect(lumaText(Buffer.from('plain words, a, b', 'utf16le'))).toBe('plain words, a, b')
  // 「中文，好」 in the Chinese Windows encoding.
  expect(lumaText(Buffer.from([0xd6, 0xd0, 0xce, 0xc4, 0xa3, 0xac, 0xba, 0xc3]))).toBe('中文，好')
})

it('leaves a program or picture alone', () => {
  expect(lumaText(Buffer.from([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0, 4, 0, 0, 0, 0xff, 0xff, 0, 0]))).toBeNull()
  expect(lumaText(Buffer.alloc(0))).toBe('')
})
