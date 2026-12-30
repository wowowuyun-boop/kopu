// `orca luma table`: a spreadsheet from plain lines of text, with nothing to install and no script left behind.
import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, resolve } from 'node:path'
import { readTextOrFileFlag } from '../arguments/command-body-input'
import {
  getOptionalStringFlag,
  getPresentNonBlankRepeatedStringFlag,
  getRequiredStringFlag
} from '../arguments/flags'
import type { CommandHandler } from '../dispatch/dispatch'
import { RuntimeClientError } from '../runtime/connection/types'
import { makeCsv, makeXlsx, rowsOfText } from './make-table'

export const tableCommand: CommandHandler = async ({ flags, cwd, json }) => {
  const said = getRequiredStringFlag(flags, 'file')
  const path = resolve(cwd, said)
  const fromFile = getOptionalStringFlag(flags, 'rows-file') === undefined ? [] : [(await readTextOrFileFlag(flags, cwd, 'rows', true)) ?? '']
  const texts = fromFile.length > 0 ? fromFile : (getPresentNonBlankRepeatedStringFlag(flags, 'rows') ?? [])
  const names = getPresentNonBlankRepeatedStringFlag(flags, 'sheet') ?? []
  const blank = Number(getOptionalStringFlag(flags, 'blank') ?? 0)
  const wrong =
    texts.length === 0
      ? '没有内容。用 --rows 写，一行一行，格子用 | 隔开，第一行是表头。'
      : !isAbsolute(said) && process.env.ORCA_AGENT_SESSION_ID
        ? '要写完整路径：主人没说放哪，就放在工作区里（消息旁边的 [工作区：…] 写着在哪）。'
        : !/\.(?:xlsx|csv)$/i.test(path)
        ? '文件名要以 .xlsx 或 .csv 结尾。'
        : !Number.isInteger(blank) || blank < 0 || blank > 1_000
          ? '--blank 是空行数，0 到 1000。'
          : flags.get('replace') !== true && existsSync(path)
            ? `已经有这个文件了：${path}。改这一份就加 --replace，另做一份就换个名字。`
            : null
  if (wrong) {
    throw new RuntimeClientError('invalid_argument', wrong)
  }
  const sheets = texts.map((text, at) => ({ name: names[at] ?? '', rows: rowsOfText(text) }))
  const bytes = /\.csv$/i.test(path) ? makeCsv(sheets[0]!, blank) : makeXlsx(sheets, blank)
  try {
    // One new folder at most: a workspace that is gone must not come back as an empty one.
    if (!existsSync(dirname(path))) {
      await mkdir(dirname(path))
    }
    await writeFile(path, bytes)
  } catch (error) {
    const code = error instanceof Error && 'code' in error ? String(error.code) : ''
    throw new RuntimeClientError(
      'write_failed',
      code === 'EBUSY'
        ? `这个文件正被别的程序开着，写不进去：${path}。请主人先关掉它，或者换个名字。`
        : /^(?:EPERM|EACCES|EROFS)$/.test(code)
          ? `沙箱里写不进这个位置：${path}。带上提权参数再跑一次，程序会问主人。`
          : code === 'ENOENT'
            ? `这个文件夹不在：${dirname(path)}。别换地方放，告诉主人工作区打不开，请他重新选。`
            : `没写成（${code || '原因不明'}）：${path}`
    )
  }
  if (json) {
    process.stdout.write(`${JSON.stringify({ ok: true, result: { path } })}\n`)
    return
  }
  process.stdout.write(`做好了：${path}\n${sheets.map(({ rows }) => `${rows.length - 1} 行 ${rows[0]!.length} 列`).join('；')}。聊天里会自己出文件卡，不用 deliver。\n`)
}
