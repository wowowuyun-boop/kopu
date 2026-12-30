// Which of the owner's programs Windows would open a kind of file with, by the name Windows itself shows, and Windows'
// own list to pick another from. Only asked about, never changed.
import { execFile, spawn } from 'node:child_process'
import { stat } from 'node:fs/promises'
import { extname, isAbsolute, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { ownersEnvironment, storedEnvironment } from './luma-open-made'
import { LumaError } from './luma-store'

const run = promisify(execFile)
const system = (...path: string[]): string => join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', ...path)
const AGAIN_MS = 60_000
/** Asked about together, as starting to ask is what takes long. */
const USUAL = ['.xlsx', '.xls', '.csv', '.docx', '.doc', '.pptx', '.ppt', '.pdf', '.png', '.jpg', '.gif', '.webp', '.svg', '.heic', '.mp4', '.mov', '.mkv', '.mp3', '.wav', '.m4a', '.txt', '.md', '.json', '.log', '.html', '.zip', '.rar', '.7z', '.rtf']

// AssocQueryString with INIT_IGNOREUNKNOWN: a kind nobody opens has no name, not that of Windows' own 「选择应用」.
const ASK = `[Console]::OutputEncoding=[Text.Encoding]::UTF8;Add-Type -Namespace L -Name A -MemberDefinition '[DllImport("Shlwapi.dll",CharSet=CharSet.Unicode)]public static extern uint AssocQueryString(uint f,uint s,string a,string e,System.Text.StringBuilder o,ref uint n);';$r=[ordered]@{};foreach($e in $env:LUMA_ENDS -split ' '){$n=[uint32]1024;$b=New-Object Text.StringBuilder 1024;$r[$e]=if([L.A]::AssocQueryString(0x400,4,$e,$null,$b,[ref]$n) -eq 0){$b.ToString()}else{''}};$r|ConvertTo-Json -Compress`

const names = new Map<string, { name: string | null; at: number }>()
let asking: Promise<void> | null = null

async function ask(ends: readonly string[]): Promise<void> {
  const { stdout } = await run(system('WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', ASK], {
    windowsHide: true,
    encoding: 'utf8',
    timeout: 20_000,
    env: { ...process.env, LUMA_ENDS: ends.join(' ') }
  })
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: The script above writes only strings.
  for (const [end, name] of Object.entries(JSON.parse(stdout) as Record<string, string>)) {
    names.set(end, { name: name.trim() || null, at: Date.now() })
  }
}

/** Null: Windows has no program for it. */
export async function defaultProgram(path: string): Promise<string | null> {
  const end = extname(path).toLowerCase()
  if (process.platform !== 'win32' || !/^\.[\w-]{1,20}$/.test(end)) {
    return null
  }
  const fresh = (): boolean => Date.now() - (names.get(end)?.at ?? 0) < AGAIN_MS
  while (asking) {
    await asking.catch(() => undefined)
  }
  if (!fresh()) {
    asking = ask([...new Set([end, ...USUAL])]).finally(() => {
      asking = null
    })
    await asking
  }
  return names.get(end)?.name ?? null
}

/** Windows asks the owner which program; nothing opens before they pick. */
export async function pickProgram(path: string): Promise<void> {
  const file = resolve(path)
  if (!isAbsolute(path) || !(await stat(file).catch(() => null))?.isFile()) {
    throw new LumaError('file_missing', '未找到文件，请检查是否已移动或删除。')
  }
  const env = ownersEnvironment(await storedEnvironment(), process.env)
  await new Promise<void>((started, failed) => {
    // The path is the rest of the line as it stands, quotes not wanted.
    const child = spawn(system('rundll32.exe'), [`shell32.dll,OpenAs_RunDLL ${file}`], { env, stdio: 'ignore', detached: true, windowsVerbatimArguments: true })
    child.once('spawn', () => {
      child.unref()
      started()
    })
    child.once('error', () => failed(new LumaError('not_started', '无法打开程序选择窗口，请重试。')))
  })
}
