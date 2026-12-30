import { expect, it } from 'vitest'
import { assetKind } from './asset-kinds'

it('sorts files by what they are to the owner, and calls the unknown a source file', () => {
  const kinds = Object.fromEntries(
    ['12月账本.xlsx', '清单.TXT', '海报.png', '开场.mp4', '录音.m4a', '改名工具.exe', '启动.bat', '邀请.html', 'core.ps1', '源码.zip', 'days.js', '没有后缀', '怪.xyz', 'a.exe. '].map((name) => [name, assetKind(`C:\\做\\${name}`)])
  )
  expect(kinds).toEqual({
    '12月账本.xlsx': 'document', '清单.TXT': 'document', '海报.png': 'picture', '开场.mp4': 'media', '录音.m4a': 'media',
    '改名工具.exe': 'tool', '启动.bat': 'tool', '邀请.html': 'tool', 'core.ps1': 'source', '源码.zip': 'source', 'days.js': 'source',
    没有后缀: 'source', '怪.xyz': 'source', 'a.exe. ': 'tool'
  })
})
