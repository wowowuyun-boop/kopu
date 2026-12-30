// 选文件、选文件夹的系统窗口由 Picker.exe 打开（luma/distribution/Picker.cs）：Kopu 自己的用户目录是私有的，在这里打开时
// 「桌面」「文档」会指到不存在的地方。打不开时返回 null，由原来的窗口顶上。
import { execFile } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { BrowserWindow, OpenDialogOptions, OpenDialogReturnValue } from 'electron'

const pickerPath = (): string | null => {
  const bin = process.env.LUMA_BIN
  const path = process.platform === 'win32' && process.env.LUMA_MODE === 'public' && bin ? join(bin, 'Picker.exe') : null
  return path && existsSync(path) ? path : null
}

/** Where the window opens: the folder asked for, else 「文档」 as the launcher found it. */
export function startFolder(asked: string | undefined): string {
  for (const path of asked ? [asked, dirname(asked)] : []) {
    if (statSync(path, { throwIfNoEntry: false })?.isDirectory()) {
      return path
    }
  }
  return process.env.LUMA_DOCUMENTS ?? ''
}

const clean = (text: string): string => text.replaceAll('|', ' ')
export const filterWords = (filters: OpenDialogOptions['filters']): string =>
  (filters ?? [])
    .map(({ name, extensions }) => `${clean(name)}|${extensions.map((one) => (one === '*' ? '*.*' : `*.${clean(one)}`)).join(';')}`)
    .join('|')

export async function pickWithOwnersFolders(
  options: OpenDialogOptions,
  parent?: BrowserWindow | null
): Promise<OpenDialogReturnValue | null> {
  const picker = pickerPath()
  if (!picker) {
    return null
  }
  const wants = options.properties ?? []
  const window = parent && !parent.isDestroyed() ? parent : null
  const args = [
    wants.includes('openDirectory') ? 'folders' : 'files',
    wants.includes('multiSelections') ? 'many' : 'one',
    window ? window.getNativeWindowHandle().readBigUInt64LE().toString() : '0',
    options.title ?? '',
    startFolder(options.defaultPath),
    filterWords(options.filters)
  ]
  try {
    return await new Promise((resolve, reject) => {
      execFile(picker, args, { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 }, (error, stdout) => {
        if (error) {
          reject(error)
          return
        }
        const filePaths = stdout.split('\n').filter(Boolean)
        resolve({ canceled: filePaths.length === 0, filePaths })
      })
    })
  } catch (error) {
    console.warn('[luma] the picker did not open', error)
    return null
  } finally {
    // Windows holds the window behind a picker still; one that ended badly would leave it so.
    if (window && !window.isDestroyed()) {
      window.setEnabled(true)
      window.focus()
    }
  }
}
