import { expect, it } from 'vitest'
import { programFailure, stepWords } from './model-program-words'

const step = (phase: 'downloading' | 'extracting', downloadedBytes: number, totalBytes: number | null) =>
  stepWords({ id: 'a', kind: 'install', phase, downloadedBytes, totalBytes })

it('counts what has come down', () => {
  expect(step('downloading', 0, 336e6)).toEqual({ words: '正在连接下载服务器…', percent: 0 })
  expect(step('downloading', 84e6, 336e6)).toEqual({ words: '正在下载，84 / 336 MB', percent: 25 })
  expect(step('downloading', 5e6, null).percent).toBeNull()
  expect(step('extracting', 1, 1)).toEqual({ words: '下载完成，正在安装…', percent: null })
})

it.each([
  ['Download interrupted','下载中断，请重试。'],
  ['Proxy connection failed','无法连接代理，请检查代理软件后重试。'],
  ['Not enough disk space','磁盘空间不足，请清理后重试。'],
  ["Couldn't download Codex. Check your network connection or proxy, then try again.", '无法连接下载服务器，请检查网络后重试。'],
  ['Looking up the latest release took longer than a minute. Try again.', '无法连接下载服务器，请检查网络后重试。'],
  ['fetch failed', '无法连接下载服务器，请检查网络后重试。'],
  ["The Codex download didn't match the release Orca expects, so nothing was installed. Updating Orca may fix this.", '下载文件校验失败，请重新下载。'],
  ['The Codex download did not match its pinned checksum, so nothing was installed.', '下载文件校验失败，请重新下载。'],
  ['Antigravity needs 1.5 GB of free disk space to install.', '磁盘空间不足，请至少释放 1.5 GB。'],
  ["Couldn't unpack the Codex download. tar: Error", '安装失败，请检查安全软件是否拦截安装。'],
  ["Codex couldn't start on this host, so it wasn't installed.", '无法打开下载的文件，请检查系统兼容性。'],
  ['?', '安装失败，请重试。']
])('%s', (raw, words) => {
  expect(programFailure(raw, false)).toBe(words)
})

it('sends someone with a proxy to look at that', () => {
  expect(programFailure('fetch failed', true)).toBe('无法连接下载服务器，请检查代理设置后重试。')
})
