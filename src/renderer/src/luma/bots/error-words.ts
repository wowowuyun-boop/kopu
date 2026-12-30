// 把底层错误转成主人能看懂的中文人话；英文错误码、本机文件路径和堆栈只进日志，不直接露到界面上。
const CHINESE = /[\u4e00-\u9fff]/
const RAW_PATH = /(?:[A-Za-z]:\\|\\\\[^\\]+\\|\/(?:Users|home|tmp|var|etc|mnt|opt)\/)/
const RAW_CODE =
  /\b(?:EPERM|EACCES|ENOENT|EBUSY|ENOSPC|EROFS|EISDIR|ENOTDIR|EINVAL|EEXIST|EIO|EMFILE|ENFILE|ETIMEDOUT|ECONNREFUSED|ECONNRESET)\b/
const RAW_TECH =
  /\b(?:TypeError|ReferenceError|SyntaxError|RangeError|AssertionError|SQLITE_[A-Z_]+|operation not permitted|permission denied|no such file or directory|resource busy|read-only file system|no space left)\b/i
const STACK_LINE = /\n\s*at\s+/

const PERMISSION_ERROR = /\b(?:EPERM|EACCES|EROFS)\b|operation not permitted|permission denied|read-only file system/i
const BUSY_ERROR = /\bEBUSY\b|resource busy/i
const SPACE_ERROR = /\bENOSPC\b|no space left/i
const MISSING_ERROR = /\bENOENT\b|no such file or directory/i

const SIGN_IN_UNFINISHED = "Codex sign-in didn't finish"

const FALLBACK = '操作失败，请重试。'

function looksTechnical(text: string): boolean {
  return RAW_PATH.test(text) || RAW_CODE.test(text) || RAW_TECH.test(text) || STACK_LINE.test(text)
}

function friendlyOsError(text: string): string | null {
  if (text.includes(SIGN_IN_UNFINISHED)) {
    return '登录未完成，请重新登录。'
  }
  // A program Windows would not start is no file the owner could look at.
  if (/\bspawn\b.*\b(?:EPERM|EACCES|UNKNOWN)\b/i.test(text)) {
    return '无法启动所需程序。请检查安全软件是否拦截，然后重试。'
  }
  if (PERMISSION_ERROR.test(text)) {
    return '无法修改文件。请检查文件是否只读或被其他程序占用。'
  }
  if (BUSY_ERROR.test(text)) {
    return '文件被其他程序占用，请稍后重试。'
  }
  if (SPACE_ERROR.test(text)) {
    return '磁盘空间不足，请清理后重试。'
  }
  if (MISSING_ERROR.test(text)) {
    return '未找到文件，请检查文件是否已删除或移动。'
  }
  return null
}

/** Formats any error into plain Chinese without leaking English codes, paths, or stack traces. */
export function formatLumaErrorWords(
  error: unknown,
  fallbackMessage?: (error: unknown) => string
): string {
  const own = error instanceof Error ? error.message.trim() : typeof error === 'string' ? error.trim() : ''
  const mappedOwn = own ? friendlyOsError(own) : null
  if (mappedOwn) {
    return mappedOwn
  }
  if (own && CHINESE.test(own) && !looksTechnical(own)) {
    return own.replaceAll('Orca', 'Kopu')
  }
  const extra = fallbackMessage ? fallbackMessage(error).trim() : ''
  const mappedExtra = extra ? friendlyOsError(extra) : null
  if (mappedExtra) {
    return mappedExtra
  }
  if (extra && CHINESE.test(extra) && !looksTechnical(extra)) {
    return extra.replaceAll('Orca', 'Kopu')
  }
  return FALLBACK
}
