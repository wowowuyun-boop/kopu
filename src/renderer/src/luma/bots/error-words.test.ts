import { describe, expect, it } from 'vitest'
import { formatLumaErrorWords } from './error-words'

describe('formatLumaErrorWords', () => {
  it('hides English codes and local Chinese paths on read-only EPERM errors', () => {
    const err = new Error(
      "EPERM: operation not permitted, open 'C:\\Users\\demo\\Kopu-资料栏测试\\profile\\bots\\bot\\SOUL.md'"
    )
    const msg = formatLumaErrorWords(err)
    expect(msg).toBe('无法修改文件。请检查文件是否只读或被其他程序占用。')
    expect(msg).not.toMatch(/[A-Za-z]:\\|EPERM|SOUL\.md/)
  })

  it('does not call a program Windows would not start a file', () => {
    expect(formatLumaErrorWords(new Error('spawn EPERM'))).toBe('无法启动所需程序。请检查安全软件是否拦截，然后重试。')
    expect(formatLumaErrorWords(new Error("spawn C:\\Program Files\\codex.exe EACCES"))).toContain('无法启动所需程序')
  })

  it('maps ENOENT, EBUSY, and ENOSPC to human-readable Chinese without leaking paths', () => {
    expect(formatLumaErrorWords(new Error("ENOENT: no such file or directory, open 'D:\\中文路径\\a.md'"))).toContain(
      '未找到文件'
    )
    expect(formatLumaErrorWords(new Error("EBUSY: resource busy or locked, open 'D:\\中文\\b.md'"))).toContain(
      '被其他程序占用'
    )
    expect(formatLumaErrorWords(new Error('ENOSPC: no space left on device'))).toContain('磁盘空间不足')
  })

  it('keeps clean Chinese backend refusals and renames Orca to Kopu', () => {
    expect(formatLumaErrorWords(new Error('名字太长了，最多 40 个字。'))).toBe('名字太长了，最多 40 个字。')
    expect(formatLumaErrorWords(new Error('Orca 暂时连不上。'))).toBe('Kopu 暂时连不上。')
  })

  it('falls back to plain Chinese for raw English or stack-trace errors even when Chinese appears in a path', () => {
    const raw = new Error('TypeError: failed at C:\\工作目录\\foo.ts\n    at save (C:\\工作目录\\bar.ts:1:1)')
    expect(formatLumaErrorWords(raw)).toBe('操作失败，请重试。')
    expect(formatLumaErrorWords(new Error('Request failed with status 500'))).toBe('操作失败，请重试。')
  })
})
