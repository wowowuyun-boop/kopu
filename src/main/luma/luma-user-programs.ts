// 用户自己装的 Claude、Codex、Antigravity、DeepSeek Harness：启动器只把它们在哪告诉这里（LUMA_USER_PROGRAMS），不放进 PATH。
// 按程序分别读一次版本，各自记住测过的可执行文件路径；一家不合格不影响同目录其他家，其余的当作没有，由 Kopu 自己那份顶上。只读版本，从不改动、更新用户的程序。
import { existsSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { delimiter, isAbsolute, join } from 'node:path'
import { runProcess } from '@orca/process-host'
import { readCodexAppBinDirectoriesAsync } from '../../shared/shell/command-resolution/codex-app-launcher'
import { getExecutableNames } from '../../shared/shell/command-resolution/executable-names'
import { isTested, readVersion, TESTED_PROGRAMS, type TestedProgram } from './luma-tested-programs'

const VERSION_TIMEOUT_MS = 10_000
// Asking agy its version must not make it update itself.
const ASK_ENV = { DISABLE_AUTOUPDATER: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', AGY_CLI_DISABLE_AUTO_UPDATE: 'true', NO_COLOR: '1' }

const COMMAND_TO_PROGRAM = Object.fromEntries(
  (Object.entries(TESTED_PROGRAMS) as [TestedProgram, { command: string }][]).map(([program, { command }]) => [command, program])
) as Record<string, TestedProgram>

async function programIn(folder: string, command: string): Promise<string | null> {
  const names = command === 'claude' && process.platform === 'win32' ? ['claude.exe'] : getExecutableNames(process.platform, command)
  for (const name of names) {
    const path = join(folder, name)
    if (await stat(path).then((file) => file.isFile(), () => false)) {
      return path
    }
  }
  return null
}

/** Null when it can't be started, does not answer in time, or says something else. */
export async function askVersion(program: TestedProgram, path: string, timeoutMs = VERSION_TIMEOUT_MS): Promise<string | null> {
  try {
    const { code, timedOut, stdout } = await runProcess({
      program: path,
      args: ['--version'],
      env: { ...process.env, ...ASK_ENV },
      timeoutMs,
      maxOutputBytes: 64 * 1024
    })
    return code === 0 && !timedOut ? readVersion(program, stdout.trim()) : null
  } catch {
    return null
  }
}

/** Per-program lookup: each program gets its own first tested executable path; an untested sibling in the same folder does not exclude others. */
export async function testedPrograms(
  folders: readonly string[],
  programs: readonly TestedProgram[],
  timeoutMs?: number,
  ask: (program: TestedProgram, path: string, timeoutMs?: number) => Promise<string | null> = askVersion
): Promise<Partial<Record<TestedProgram, string>>> {
  const entries = await Promise.all(
    programs.map(async (program): Promise<readonly [TestedProgram, string] | null> => {
      const checks = await Promise.all(
        folders.map(async (folder) => {
          const path = await programIn(folder, TESTED_PROGRAMS[program].command)
          return path !== null && isTested(program, await ask(program, path, timeoutMs)) ? path : null
        })
      )
      const path = checks.find((entry) => entry !== null) ?? null
      return path ? [program, path] : null
    })
  )
  return Object.fromEntries(entries.filter((entry): entry is readonly [TestedProgram, string] => entry !== null))
}

let found: Partial<Record<TestedProgram, string>> = {}
let looked: Promise<void> | null = null

export function testedUserProgram(program: TestedProgram): string | null {
  return found[program] ?? null
}

export function testedUserProgramByCommand(command: string): string | null {
  const program = COMMAND_TO_PROGRAM[command]
  return program ? (found[program] ?? null) : null
}

export async function testedClaudeProgram(): Promise<string | null> {
  await userProgramsReady()
  return found.claude ?? null
}

async function look(listed: string): Promise<void> {
  // DeepSeek Harness comes with Kopu and is found first; the user's own matters only if that one is gone.
  const bundled = process.env.LUMA_BIN && existsSync(join(process.env.LUMA_BIN, 'providers', 'bin', 'dsh.cmd'))
  const programs: TestedProgram[] = bundled ? ['codex', 'antigravity', 'claude'] : ['codex', 'antigravity', 'dsh', 'claude']
  const inApps = await readCodexAppBinDirectoriesAsync().catch(() => [])
  const folders = [...new Set([...listed.split(delimiter), ...inApps])].filter((folder) => isAbsolute(folder))
  found = await testedPrograms(folders, programs)
}

/** Settles once the user's programs are looked at, once a start. Whoever is about to run or list one waits for it. */
export function userProgramsReady(): Promise<void> {
  const listed = process.env.LUMA_USER_PROGRAMS
  if (process.env.LUMA_MODE !== 'public' || listed === undefined) {
    return Promise.resolve()
  }
  return (looked ??= look(listed).catch((error: unknown) => console.warn('[luma] the user’s programs were not looked at', error)))
}
