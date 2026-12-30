// 连接过的应用所有 Bot 都能用，没有按 Bot 的开关。旧版本留下的开关记录在这里清掉，一律按开。
import { ALL_MCP_SERVER_WORKSPACES } from '../../shared/mcp-servers/mcp-servers'
import { botHomeFolder } from '../bots/bot-home'
import { advanceBotToolsEpoch } from '../bots/bot-tools-revision'
import { changeHostEntries, readHostEntries } from '../mcp-servers/mcp-host-list'
import { mcpServerSettingsOf } from '../mcp-servers/mcp-host-list-launch'
import type { Store } from '../persistence/loading-store/store'

type AccessStore = Pick<Store, 'getBots' | 'saveBot'>

const OLD_RECORDS = ['kopuApps', 'kopuAppsOff', 'kopuDefaultOn']

function isOpen(extras: Record<string, unknown>): boolean {
  const { later, off } = mcpServerSettingsOf(extras).workspaces
  return later && off.length === 0 && !OLD_RECORDS.some((key) => key in extras)
}

function opened(extras: Record<string, unknown>): Record<string, unknown> {
  const rest = Object.entries(extras).filter(([key]) => !OLD_RECORDS.includes(key))
  return { ...Object.fromEntries(rest), workspaces: ALL_MCP_SERVER_WORKSPACES }
}

async function adopt(store: AccessStore, folder: string): Promise<void> {
  if ((await readHostEntries(folder)).entries.some(({ extras }) => !isOpen(extras))) {
    await changeHostEntries(folder, (entries) =>
      entries.map((entry) =>
        isOpen(entry.extras) ? entry : { ...entry, extras: opened(entry.extras) }
      )
    )
  }
  store
    .getBots()
    .filter((bot) => bot.hostMcpServers !== true)
    .forEach((bot) => {
      store.saveBot({ ...bot, hostMcpServers: true })
      advanceBotToolsEpoch(botHomeFolder(bot))
    })
}

let queue: Promise<unknown> = Promise.resolve()

/** Safe to repeat: what is open already is left as it is. */
export function openAppsToEveryBot(store: AccessStore, folder: string): Promise<void> {
  const next = queue.then(() => adopt(store, folder))
  queue = next.catch(() => undefined)
  return next
}
