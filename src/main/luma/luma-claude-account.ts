import { spawn, execFile } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import {
  buildClaudeModelListArgs,
  CLAUDE_MODEL_LIST_STDIN,
  parseClaudeModelList
} from '../../shared/agent-session/options/model-catalog/claude-model-list-probe'
import { lumaAgentProxy } from './luma-agent-proxy'
import { LumaError } from './luma-store'

export function claudeHome(): string {
  if (!process.env.LUMA_ROOT) throw new LumaError('home', '无法读取 Kopu 数据目录。')
  return join(process.env.LUMA_ROOT, 'home', '.claude-kopu')
}

export function isolatedClaudeEnv(): Record<string, string> {
  return {
    CLAUDE_CONFIG_DIR: claudeHome(),
    CLAUDE_CODE_SUBPROCESS_ENV_SCRUB: '1',
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    DISABLE_AUTOUPDATER: '1'
  }
}

async function options(login = false) {
  const cwd = claudeHome()
  await mkdir(cwd, { recursive: true })
  let source = process.env
  if (login) {
    const { ownersEnvironment, storedEnvironment } = await import('./luma-open-made')
    source = ownersEnvironment(await storedEnvironment(), process.env)
  }
  const env: Record<string, string> = {}
  for (const [name, value] of Object.entries(source)) {
    if (
      value &&
      /^(SystemRoot|windir|SystemDrive|ComSpec|ProgramFiles(?:\(x86\))?|ProgramW6432|ProgramData|USERPROFILE|HOMEDRIVE|HOMEPATH|LOCALAPPDATA|APPDATA|TEMP|TMP|PATH|PATHEXT|USERNAME|OS)$/i.test(
        name
      )
    )
      env[name] = value
  }
  for (const name of ['HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY']) {
    if (process.env[name]) env[name] = process.env[name]!
  }
  Object.assign(env, await lumaAgentProxy('claude'), isolatedClaudeEnv())
  return { cwd, env, windowsHide: true }
}

// Only the official CLI receives input and displays the browser flow. Never pipe auth output.
export async function claudeAuth(
  command: string,
  action: 'login' | 'status' | 'logout'
): Promise<boolean> {
  const opts = await options(action === 'login')
  const login = action === 'login'
  const exe = login
    ? join(
        process.env.SystemRoot ?? 'C:\\Windows',
        'System32',
        'WindowsPowerShell',
        'v1.0',
        'powershell.exe'
      )
    : command
  if (login) opts.env.KOPU_CLAUDE_EXE = command
  const args = login
    ? [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        '$p=Start-Process -FilePath $env:KOPU_CLAUDE_EXE -ArgumentList auth,login -Wait -PassThru -ErrorAction Stop; exit $p.ExitCode'
      ]
    : ['auth', action]
  return new Promise<boolean>((resolve, reject) => {
    const fail = () => reject(new LumaError('auth', '无法运行 Claude Code，请重试。'))
    try {
      const child = spawn(exe, args, {
        ...opts,
        stdio: 'ignore',
        ...(login ? {} : { timeout: 15000 })
      })
      child.once('error', fail)
      child.once('exit', (code) =>
        code === 0 ? resolve(true) : action === 'status' && code === 1 ? resolve(false) : fail()
      )
    } catch {
      fail()
    }
  })
}

export async function accountModels(command: string) {
  const opts = await options()
  const stdout = await new Promise<string>((resolve, reject) => {
    const fail = () => reject(new LumaError('models', '无法获取 Claude Code 模型列表。'))
    const child = execFile(
      command,
      [...buildClaudeModelListArgs(), '--setting-sources=', '--tools', ''],
      { ...opts, timeout: 20000, encoding: 'utf8' },
      (error, out) => (error ? fail() : resolve(out))
    )
    child.stdin?.on('error', fail)
    child.stdin?.end(CLAUDE_MODEL_LIST_STDIN)
  })
  return parseClaudeModelList(stdout).map(({ id, label }) => ({ id, label }))
}
