export const CONNECT_URL = 'https://connect.composio.dev/mcp'
export const APP_CHANNEL = 'luma:connected-app'
export type AppRequest = { kind: 'status' | 'connect'; id: string; app?: AppSlug }
export type AppReply = {
  states?: Partial<Record<AppSlug, boolean>>
  active?: boolean
  waiting?: boolean
  error?: string
}
export const APP_NAMES = {
  gmail: 'Gmail',
  github: 'GitHub',
  googlecalendar: 'Google 日历',
  googledrive: 'Google 云端硬盘',
  outlook: 'Outlook',
  slack: 'Slack'
} as const
export type AppSlug = keyof typeof APP_NAMES
export const APP_SLUGS = Object.keys(APP_NAMES) as AppSlug[]
export function isAppSlug(value: unknown): value is AppSlug {
  return typeof value === 'string' && Object.hasOwn(APP_NAMES, value)
}
