// Kopu official direct GitHub connection (OAuth 2.0 Device Authorization Grant + Remote GitHub MCP Server).
// Shared constants, strict URL checks, and IPC contract between main, preload, and renderer.

/** Public GitHub OAuth App client ID for Kopu (no client secret is used or needed for device flow). */
export const GITHUB_CLIENT_ID = 'Ov23li2QsdhKUM2MhhkN'

/** Official hosted remote GitHub MCP Server endpoint. */
export const GITHUB_MCP_URL = 'https://api.githubcopilot.com/mcp/'

/** Official GitHub OAuth authorization server issuer (RFC 8414). */
export const GITHUB_OAUTH_ISSUER = 'https://github.com/login/oauth'
export const GITHUB_DEVICE_CODE_URL = 'https://github.com/login/device/code'
export const GITHUB_TOKEN_URL = 'https://github.com/login/oauth/access_token'
export const GITHUB_VERIFICATION_URI = 'https://github.com/login/device'
export const GITHUB_USER_API_URL = 'https://api.github.com/user'

/**
 * Minimal OAuth scopes for repositories, issues, pull requests, and reading the signed-in account name.
 * Deliberately excludes delete_repo, workflow, admin:org, gist, notifications, packages, and project.
 */
export const GITHUB_MINIMAL_SCOPE = 'repo read:user'

/** Narrowed official GitHub MCP toolsets (core 5 sets; excludes actions, governance, copilot, etc.). */
export const GITHUB_MCP_TOOLSETS = 'context,repos,issues,pull_requests,users'

/** Defense-in-depth exclusion on the remote MCP server alongside omitting delete_repo scope. */
export const GITHUB_MCP_EXCLUDE_TOOLS = 'delete_repository'

export const GITHUB_CHANNEL = 'luma:github'

export type GitHubState = 'disconnected' | 'waiting' | 'connected' | 'expired' | 'failed'

export type GitHubDeviceFailure =
  | 'cancelled'
  | 'expired'
  | 'denied'
  | 'unavailable'
  | 'refused'
  | 'unsupported'
  | 'superseded'

export type GitHubRequest =
  | { kind: 'start'; openBrowser?: boolean }
  | { kind: 'status' }
  | { kind: 'cancel' }
  | { kind: 'disconnect' }

/**
 * Public status returned to renderer.
 * Never carries device_code, access_token, refresh_token, or raw provider error payloads.
 */
export type GitHubStatus = {
  state: GitHubState
  /** Host MCP server ID in mcp-host-list (used to match the row and per-Bot switches). */
  serverId?: string
  /** Signed-in GitHub username (login), fetched from /user after login and cached in the sealed OAuth record. */
  account?: string
  /** Only set when state === 'waiting': one-time user verification code to type on github.com. */
  userCode?: string
  /** Only set when state === 'waiting': verified official https://github.com/login/device URL. */
  verificationUri?: string
  /** Only set when state === 'waiting': epoch ms when the current device code expires. */
  expiresAt?: number
  /** Only set when state === 'waiting': current polling interval in seconds. */
  interval?: number
  /** Present when state === 'failed'. */
  failure?: GitHubDeviceFailure
  /** User-facing Chinese message; never includes tokens, device codes, or internal errors. */
  error?: string
}

/** True only for the official remote GitHub MCP Server URL (with or without trailing slash). */
export function isGitHubMcpUrl(raw: string): boolean {
  try {
    const url = new URL(raw.trim())
    const pathname = url.pathname.replace(/\/+$/, '')
    return (
      url.protocol === 'https:' &&
      url.hostname.toLowerCase() === 'api.githubcopilot.com' &&
      !url.username &&
      !url.password &&
      !url.port &&
      !url.search &&
      !url.hash &&
      pathname === '/mcp'
    )
  } catch {
    return false
  }
}

/** Strict allowlist for browser-opened device login URLs: https://github.com/login/device only. */
export function isAllowedGitHubUrl(raw: string): boolean {
  try {
    const url = new URL(raw)
    return (
      url.protocol === 'https:' &&
      url.hostname.toLowerCase() === 'github.com' &&
      !url.username &&
      !url.password &&
      !url.port &&
      (url.pathname === '/login/device' || url.pathname.startsWith('/login/device/'))
    )
  } catch {
    return false
  }
}

export function githubFailureMessage(code: GitHubDeviceFailure): string {
  switch (code) {
    case 'denied':
      return '未获得 GitHub 授权，已取消连接。'
    case 'expired':
      return '验证码已过期，请重新开始连接。'
    case 'cancelled':
      return '已取消 GitHub 登录。'
    case 'unavailable':
      return '无法连接 GitHub，请检查网络或代理设置后重试。'
    case 'unsupported':
      return 'GitHub 设备登录暂不可用，请稍后重试。'
    case 'refused':
    case 'superseded':
      return 'GitHub 登录未完成，请重试。'
  }
}
