import type { ManagedRuntimeOperation } from '../../../../shared/agent-launch/installation/managed-runtime-install'

export const megabytes = (bytes: number): number => Math.max(1, Math.round(bytes / 1_000_000))

export function stepWords({ phase, downloadedBytes: done, totalBytes: total }: ManagedRuntimeOperation): {
  words: string
  percent: number | null
} {
  if (phase !== 'downloading') {
    return { words: '下载完成，正在安装…', percent: null }
  }
  return total
    ? done > 0
      ? { words: `正在下载，${megabytes(Math.min(done, total))} / ${megabytes(total)} MB`, percent: Math.min(100, Math.floor((done / total) * 100)) }
      : { words: '正在连接下载服务器…', percent: 0 }
    : { words: '正在连接下载服务器…', percent: null }
}

/** What the installer says in English, as one line for the user. `proxy`: they go online through one of their own. */
export function programFailure(raw: string, proxy: boolean): string {
  if (/Proxy connection failed|你电脑上的代理没通|ERR_(?:PROXY_CONNECTION_FAILED|TUNNEL_CONNECTION_FAILED|SOCKS_CONNECTION_FAILED)/i.test(raw)) {
    return '无法连接代理，请检查代理软件后重试。'
  }
  if (/download interrupted|ERR_CONTENT_LENGTH_MISMATCH/i.test(raw)) {
    return '下载中断，请重试。'
  }
  const space = /needs ([\d.,]+ ?[KMGT]?B) of free disk space/i.exec(raw)
  if (space) {
    return `磁盘空间不足，请至少释放 ${space[1]}。`
  }
  if (/ENOSPC|no space left|not enough (?:disk )?space/i.test(raw)) {
    return '磁盘空间不足，请清理后重试。'
  }
  if (/checksum|didn't match the release/i.test(raw)) {
    return '下载文件校验失败，请重新下载。'
  }
  if (/couldn't start on this host|is not available on/i.test(raw)) {
    return '无法打开下载的文件，请检查系统兼容性。'
  }
  if (/couldn't unpack|EACCES|EPERM|EBUSY/i.test(raw)) {
    return '安装失败，请检查安全软件是否拦截安装。'
  }
  if (/download|lookup|looking up|longer than|fetch failed|net::|network|proxy|socket|ECONN|ENOTFOUND|EAI_AGAIN|timed? ?out|LUMA_DIRECT_BLOCKED|answered \d|github/i.test(raw)) {
    return proxy
      ? '无法连接下载服务器，请检查代理设置后重试。'
      : '无法连接下载服务器，请检查网络后重试。'
  }
  return '安装失败，请重试。'
}
