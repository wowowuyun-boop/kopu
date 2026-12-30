// Kopu 测过的模型程序版本，只写在这里。换版本：实际测过以后改范围；`own` 是 Kopu 自己下载的那一份，地址、大小和校验值照官方发布页填。
// 依据：
// - claude：2.1.346 的官方 manifest.json，Windows x64 实测 SDK 0.3.346 的工具审批。
// - codex：随主人那份一直用、验收过的是 0.180.0（luma/docs/Luma 说明与验收报告.md）；测试版 2 真下载过的也是它（209 MB）。
// - antigravity：主人那份是 1.6.3（同上）；测试版 2 真下载过的是 1.6.4（335 MB）。
// - dsh：安装包里锁定的就是 0.3.0-rc.4（luma/providers/dsh/package-lock.json），由安装包带着，不下载。
import { compareAppVersions, isPrereleaseAppVersion, isValidAppVersion, parseCliVersion } from '../../shared/app-lifecycle/identity/app-version'
import { parseCodexCliVersion } from '../../shared/agent-launch/startup/codex-cli-installation'
import type { ManagedAgentCli, ManagedRuntimePin } from '../node-runtime/managed-runtime-release'

export type TestedProgram = 'codex' | 'antigravity' | 'dsh' | 'claude'
type Tested = { command: string; from: string; to: string; own?: ManagedRuntimePin }

export const TESTED_PROGRAMS: Record<TestedProgram, Tested> = {
  claude: {
    command: 'claude',
    from: '2.1.346',
    to: '2.1.346',
    own: {
      version: '2.1.346',
      url: 'https://downloads.claude.ai/claude-code-releases/2.1.346/win32-x64/claude.exe',
      archiveSha256: '04bb534359956e47bd24441143fa86687b55054b6fc4ed7951ae7428589a655a',
      archiveBytes: 309_195_424,
      format: 'file',
      executables: ['claude.exe']
    }
  },
  codex: {
    command: 'codex',
    from: '0.180.0',
    to: '0.180.0',
    own: {
      version: '0.180.0',
      url: 'https://github.com/openai/codex/releases/download/rust-v0.180.0/codex-package-x86_64-pc-windows-msvc.tar.gz',
      archiveSha256: 'd2a45511115ca306fe7827d55e202af3ac25a200962a6ac4cdbb35a621dcfa8b',
      archiveBytes: 209_374_184,
      format: 'tar.gz',
      executables: [
        'bin/codex.exe',
        'bin/codex-code-mode-host.exe',
        'codex-path/rg.exe',
        'codex-resources/codex-command-runner.exe',
        'codex-resources/codex-windows-sandbox-setup.exe'
      ]
    }
  },
  antigravity: {
    command: 'agy',
    from: '1.6.3',
    to: '1.6.4',
    own: {
      version: '1.6.4',
      url: 'https://storage.googleapis.com/antigravity-public/antigravity-cli/1.6.4-4620199824064512/windows-x64/cli_windows_x64.exe',
      archiveSha512:
        '23a63ac81eac53b55b62f41638b684a38c80a961a875999e71a14279e6e338582264a270c1fa09871006522839c3af8dd1e22a980f14e6e6728c90fced14bb2c',
      archiveBytes: 335_365_632,
      format: 'file',
      executables: ['agy.exe']
    }
  },
  dsh: { command: 'dsh', from: '0.3.0-rc.4', to: '0.3.0-rc.4' }
}

export function isTested(program: TestedProgram, version: string | null): boolean {
  const { from, to } = TESTED_PROGRAMS[program]
  if (version === null || !isValidAppVersion(version)) {
    return false
  }
  // A trial build between two tested versions is neither of them.
  return isPrereleaseAppVersion(version)
    ? version === from || version === to
    : compareAppVersions(version, from) >= 0 && compareAppVersions(version, to) <= 0
}

export const readVersion = (program: TestedProgram, answered: string): string | null =>
  program === 'codex' ? parseCodexCliVersion(answered) : parseCliVersion(answered)

/** Kopu's own copy stays at the tested build instead of following the newest one; an untested copy counts as none. */
export function keptToTested(program: 'codex' | 'antigravity' | 'claude', cli: ManagedAgentCli): ManagedAgentCli {
  if (process.env.LUMA_MODE !== 'public') {
    return cli
  }
  const { label, root, validate, prepare } = cli.runtime
  const pin = process.platform === 'win32' && process.arch === 'x64' ? (TESTED_PROGRAMS[program].own ?? null) : null
  return {
    ...cli,
    runtime: {
      label,
      root,
      ...(validate && { validate }),
      ...(prepare && { prepare }),
      pin: () => pin,
      accepts: (version) => isTested(program, version)
    }
  }
}
