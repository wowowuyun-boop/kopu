// Bot 需要一个还用不了的应用时，在对话里出一张「连接」卡。登录由主人在窗口里点，这里只判断要不要出卡、记住卡走到哪一步。
import { CONNECT_URL } from '../../shared/luma/composio'
import {
  CONNECT_APPS,
  connectAppOf,
  type LumaConnectCard,
  type LumaConnectOffer,
  type LumaConnectStatus
} from '../../shared/luma/connect-card'
import type { McpServer } from '../../shared/mcp-servers/mcp-servers'
import { runtimeBotChats } from '../bots/bot-chat-session'
import { writeInChatThrough } from '../bots/bot-chat-status-line'
import { botOfSession } from '../bots/bot-session-tabs'
import { appConnection } from '../bots/tool-relay/composio-connect'
import { readMcpHostList, readHostEntries } from '../mcp-servers/mcp-host-list'
import { mcpHostListFolder } from '../mcp-servers/mcp-host-list-folder'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { freshId } from './luma-book'
import { NOTE_LINE } from './luma-remember'
import { createLumaStore, LumaError, type LumaStore } from './luma-store'

/** `sessionId`: the chat it stands in, which goes on once it is done. */
type Card = Omit<LumaConnectCard, 'name'> & { at: number; sessionId?: string }
let store: LumaStore<{ cards: Card[] }> | null = null
export const connectCardsStore = (): LumaStore<{ cards: Card[] }> =>
  (store ??= createLumaStore<{ cards: Card[] }>('connect-cards', () => ({ cards: [] })))
const KEPT = 200

type App = NonNullable<ReturnType<typeof connectAppOf>>
const sameAddress = (a: string, b: string): boolean => a.replace(/\/+$/, '') === b.replace(/\/+$/, '')
const signedIn = ({ signIn, keyMissing }: McpServer): boolean =>
  !keyMissing && (signIn === undefined || signIn.state === 'signed-in')

/** Whether it is connected, which gives it to every Bot. In doubt it is not: a card too many does no harm. */
async function usable(app: App): Promise<boolean> {
  const folder = mcpHostListFolder()
  const address = 'url' in app ? app.url : CONNECT_URL
  const server = (await readMcpHostList(folder)).servers.find(({ detail }) => sameAddress(detail, address))
  if (!server || !signedIn(server)) {
    return false
  }
  if ('url' in app) {
    return true
  }
  const entry = (await readHostEntries(folder)).entries.find(({ id }) => id === server.id)
  if (!entry || !('url' in entry.server) || !entry.server.credential) {
    return false
  }
  try {
    const { states } = await appConnection({ folder, credentialId: entry.server.credential })
    return states?.[app.slug] === true
  } catch (error) {
    console.warn('[luma] whether an app is connected could not be asked', error)
    return false
  }
}

export async function offerConnect(
  runtime: Pick<OrcaRuntimeService, 'bots'>,
  { sessionId, app: said }: { sessionId: string; app: string }
): Promise<LumaConnectOffer> {
  const bot = botOfSession(runtime.bots, sessionId)
  if (!bot) {
    throw new LumaError('no_bot', '只有 Bot 自己的聊天里能出这张卡。')
  }
  const app = connectAppOf(said)
  if (!app) {
    throw new LumaError(
      'no_app',
      `没有叫「${said}」的应用。能连的有：${CONNECT_APPS.map(({ name }) => name).join('、')}。别的请主人在「连接」页添加自定义地址。`
    )
  }
  if (await usable(app)) {
    return { name: app.name, result: 'usable' }
  }
  const id = freshId()
  await connectCardsStore().update((state) => {
    state.cards = [...state.cards, { id, app: app.key, botId: bot.id, sessionId, status: 'open' as const, at: Date.now() }].slice(-KEPT)
  })
  const host = getStructuredAgentSessionHost()
  const shown =
    host !== null &&
    host !== undefined &&
    (await writeInChatThrough(host, sessionId, { kind: 'status', text: `是否连接「${app.name}」？` }, `${NOTE_LINE}:connect-${id}:`))
  // Only once the new one is there does an older one stop asking.
  await connectCardsStore().update((state) => {
    if (!shown) {
      state.cards = state.cards.filter((card) => card.id !== id)
      return
    }
    for (const card of state.cards) {
      if (card.id !== id && card.status === 'open' && card.botId === bot.id && card.app === app.key) {
        card.status = 'replaced'
      }
    }
  })
  return { name: app.name, result: shown ? 'shown' : 'not-shown' }
}

const view = ({ id, app, botId, status }: Card): LumaConnectCard => ({
  id,
  app,
  botId,
  status,
  name: connectAppOf(app)?.name ?? app
})

export async function readConnectCard(id: string): Promise<LumaConnectCard> {
  const card = (await connectCardsStore().read()).cards.find((entry) => entry.id === id)
  if (!card) {
    throw new LumaError('card_not_found', '卡片记录已失效。')
  }
  return view(card)
}

/** The Bot goes on where it stopped, as if the owner had said so: behind a running turn, and with the app in its hands. */
function goOn(runtime: OrcaRuntimeService, { app, botId, sessionId }: Card): void {
  if (!sessionId || botOfSession(runtime.bots, sessionId)?.id !== botId) {
    return
  }
  const name = connectAppOf(app)?.name ?? app
  void runtimeBotChats(runtime)
    .sendToSession(botId, sessionId, `已连接${/^[a-z]/i.test(name) ? ` ${name}` : name}，请继续。`)
    .catch((error: unknown) => console.warn('[luma] a Bot was not told to go on after a connect card', error))
}

/** The first answer stands: a card pressed again, or in a second window, changes nothing and tells nobody. */
export async function answerConnectCard(
  runtime: OrcaRuntimeService,
  id: string,
  answer: Extract<LumaConnectStatus, 'done' | 'declined'>,
  pressed = false
): Promise<LumaConnectCard> {
  const first = await connectCardsStore().update((state) => {
    const card = state.cards.find((entry) => entry.id === id)
    if (card?.status !== 'open') {
      return null
    }
    card.status = answer
    return card
  })
  if (first && answer === 'done' && pressed) {
    goOn(runtime, first)
  }
  return readConnectCard(id)
}
