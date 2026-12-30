import { describe, expect, it } from 'vitest'
import { lumaFileLook, lumaFileRuns, lumaPreview } from './file-kinds'

describe('lumaFileRuns', () => {
  it('catches programs however their name is dressed up', () => {
    for (const path of [
      'C:/a/安装.exe',
      'C:/a/run.BAT',
      'C:/a/快捷方式.lnk',
      'C:/a/报告.pdf.exe',
      // Windows drops trailing dots and spaces, so these still run.
      'C:/a/run.exe.',
      'C:/a/run.cmd . '
    ]) {
      expect(lumaFileRuns(path), path).toBe(true)
      expect(lumaPreview(path), path).toBeNull()
    }
  })

  it('shows what a script says without ever running it', () => {
    expect(lumaFileRuns('C:/a/go.ps1')).toBe(true)
    expect(['C:/a/go.ps1', 'a.py', 'a.js'].map(lumaPreview)).toEqual(['text', 'text', 'text'])
  })

  it('leaves documents alone', () => {
    for (const path of ['C:/exe/报告.pdf', 'C:/a/exe', 'C:/a/账单.xlsx', 'C:/a/说明.md']) {
      expect(lumaFileRuns(path), path).toBe(false)
    }
  })
})

it('opens the usual kinds here, and has no way to show the rest', () => {
  expect(['账.xlsx', '老账.XLS', '单.csv', '信.docx', '会.pptx'].map(lumaPreview)).toEqual(Array.from({ length: 5 }, () => 'office'))
  expect(['图.heic', '包.zip', '同.pdf', '片.mkv', '歌.opus'].map(lumaPreview)).toEqual(['image', 'packed', 'pdf', 'video', 'audio'])
  expect(['信.doc', '会.ppt', '便笺.rtf', '包.7z', '包.rar', '没有后缀'].map(lumaPreview)).toEqual(Array.from({ length: 6 }, () => null))
})

it('shows what a page, a table or a film looks like, and only the icon of the rest', () => {
  expect(['合同.docx', '账本.xlsx', '行程.pdf', '片子.mp4'].every(lumaFileLook)).toBe(true)
  expect(['改名.exe', 'run.bat', '打包.zip', 'a.ts', '歌.mp3', '图.png'].some(lumaFileLook)).toBe(false)
})
