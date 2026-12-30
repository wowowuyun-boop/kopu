// The owner's press on 「打开」 for a program one of their Bots made. Only the owner's own window may ask, only for a
// file that is still exactly what that Bot finished, and it runs as a double click would: with the owner's own
// folders and settings around it, none of Luma's.
import { execFile, spawn } from 'node:child_process'
import { readFile, stat } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { fromTheWeb, hashFile, partsOf, RUNNABLE } from '../../../luma/guard/made.mjs'
import { botsOfChats } from './luma-given'
import { trustPrograms } from './luma-programs'
import { lumaFolder, LumaError } from './luma-store'

type Made = { path: string; hash: string; sessionId: string }
const run = promisify(execFile)
const LINKED = 30

export async function madeBy(botId: string, folder = lumaFolder(), chats = botsOfChats()): Promise<Set<string>> {
  const [text, owners] = await Promise.all([readFile(join(folder, 'made.jsonl'), 'utf8').catch(() => ''), chats])
  return new Set(
    text.split('\n').flatMap((line) => {
      try {
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Written only by Luma's own guard.
        const row = JSON.parse(line) as Made
        return owners[row.sessionId] === botId ? [row.hash] : []
      } catch {
        return []
      }
    })
  )
}

/** Whether every file that would run is this Bot's own work as it left it; pure but for reading the files. */
export function runsOnlyMade(path: string, made: ReadonlySet<string>, seen = new Set<string>()): boolean {
  // Two scripts may name each other; many more than this is no small tool.
  if (seen.has(path.toLowerCase())) {
    return true
  }
  seen.add(path.toLowerCase())
  const hash = hashFile(path)
  if (!hash || !made.has(hash) || fromTheWeb(path) || seen.size > LINKED) {
    return false
  }
  const parts = partsOf(path)
  return parts !== null && parts.every((part) => runsOnlyMade(part, made, seen))
}

export async function canOpenMade(botId: string, path: string): Promise<boolean> {
  return isAbsolute(path) && RUNNABLE.test(path) && runsOnlyMade(resolve(path), await madeBy(botId))
}

/** What Windows gives a program the owner starts: its own settings with none of Luma's folders, proxy or hooks. */
export function ownersEnvironment(stored: Record<string, string>, here: NodeJS.ProcessEnv): Record<string, string> {
  const env = new Map<string, [string, string]>()
  const put = (name: string, value: string | undefined): void => {
    if (value) {
      env.set(name.toLowerCase(), [name, value])
    }
  }
  for (const name of ['SystemRoot', 'windir', 'SystemDrive', 'ComSpec', 'ProgramFiles', 'ProgramFiles(x86)', 'ProgramW6432', 'ProgramData', 'ALLUSERSPROFILE', 'CommonProgramFiles', 'CommonProgramFiles(x86)', 'CommonProgramW6432', 'PUBLIC', 'COMPUTERNAME', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'OS', 'PATHEXT']) {
    put(name, here[name])
  }
  Object.entries(stored).forEach(([name, value]) => put(name, value))
  const expand = (value: string): string =>
    value.replace(/%([^%]+)%/g, (all, name: string) => env.get(name.toLowerCase())?.[1] ?? all)
  return Object.fromEntries([...env.values()].map(([name, value]) => [name, expand(expand(value))]))
}

const READ_STORED = `[Console]::OutputEncoding=[Text.Encoding]::UTF8;$o=[ordered]@{};$m=[Environment]::GetEnvironmentVariables('Machine');$u=[Environment]::GetEnvironmentVariables('User');foreach($k in $m.Keys){$o[$k]=[string]$m[$k]};foreach($k in $u.Keys){if($k -eq 'Path'){$o['Path']=[string]$m['Path']+';'+[string]$u['Path']}else{$o[$k]=[string]$u[$k]}};$v=Get-Item 'HKCU:\\Volatile Environment';foreach($k in $v.GetValueNames()){$o[$k]=[string]$v.GetValue($k)};$o['TEMP']=$o['LOCALAPPDATA']+'\\Temp';$o['TMP']=$o['TEMP'];$o|ConvertTo-Json -Compress`

export async function storedEnvironment(): Promise<Record<string, string>> {
  const { stdout } = await run(
    join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-Command', READ_STORED],
    { windowsHide: true, encoding: 'utf8', timeout: 15_000 }
  )
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: The script above writes only strings.
  const stored = JSON.parse(stdout) as Record<string, string>
  if (!stored.USERPROFILE) {
    throw new Error('the owner’s environment could not be read')
  }
  return stored
}

/** A double click on this file, as one line for cmd.exe: `start` gives it a window and console of its own, which a
 *  batch file with a question or a pipe in it needs. */
export function lineOf(path: string, root = process.env.SystemRoot ?? 'C:\\Windows'): string {
  const system = (name: string): string => `"${join(root, 'System32', name)}"`
  const what = /\.(bat|cmd)$/i.test(path)
    ? `${system('cmd.exe')} /d /s /c ""${path}""`
    : /\.vbs$/i.test(path)
      ? `${system('wscript.exe')} "${path}"`
      : /\.hta$/i.test(path)
        ? `${system('mshta.exe')} "${path}"`
        : `"${path}"`
  return `"start "" /d "${dirname(path)}" ${what}"`
}

export async function openMade(botId: string, path: string): Promise<void> {
  if (!(await stat(path).catch(() => null))?.isFile()) {
    throw new LumaError('file_missing', '未找到文件，请检查是否已移动或删除。')
  }
  // Asked again at the press: the file may have changed since its card was drawn.
  if (!(await canOpenMade(botId, path))) {
    throw new LumaError('not_made_here', '此程序并非由当前 Bot 生成或生成后已被修改，无法直接运行。请在所在文件夹中确认安全后再打开。')
  }
  // cmd.exe reads these even inside quotes.
  if (/[%"^!]/.test(path)) {
    throw new LumaError('odd_name', '文件名含特殊字符，请在所在文件夹中打开。')
  }
  await trustPrograms([dirname(path)])
  const env = ownersEnvironment(await storedEnvironment(), process.env)
  await new Promise<void>((started, failed) => {
    const child = spawn(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'cmd.exe'), ['/d', '/s', '/c', lineOf(path)], {
      cwd: dirname(path),
      env,
      stdio: 'ignore',
      windowsHide: true,
      windowsVerbatimArguments: true
    })
    child.once('spawn', () => {
      child.unref()
      started()
    })
    child.once('error', () => failed(new LumaError('not_started', `「${basename(path)}」打开失败，请检查文件权限。`)))
  })
}
