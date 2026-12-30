// What the window's own pages read and change. Bots have no use for any of it, so none may call them.
import { writeFile } from 'node:fs/promises'
import {PageQuery,PageEdit,PageExport} from '../../../../shared/luma/pages'
import {editPage,pageFeed} from '../../../luma/luma-boards'
import {pageBytes} from '../../../luma/luma-page-export'
import { LumaChat } from '../../../../shared/luma/luma-contract'
import {
  LumaBotRef,
  LumaCardChange,
  LumaFilePeek,
  LumaGroupChange,
  LumaUnreadRead,
  type LumaBotCard,
  type LumaChatCards,
  type LumaChatFile,
  type LumaGroup,
  type LumaLimitWait,
  type LumaMadeFile,
  type LumaPeek,
  type LumaStoppedTimers
} from '../../../../shared/luma/views'
import { botCard } from '../../../luma/luma-bot-card'
import { cardsOf, changeCard } from '../../../luma/luma-cards'
import { exchangesOf } from '../../../luma/luma-exchanges'
import { lumaGroups, setGroups } from '../../../luma/luma-groups'
import { limitWaits } from '../../../luma/luma-limits'
import { filesOfChat, isMade, madeFiles } from '../../../luma/luma-made'
import { defaultProgram, pickProgram } from '../../../luma/luma-open-with'
import { peekFile } from '../../../luma/luma-peek'
import { stoppedTimers } from '../../../luma/luma-timers'
import { unreadCounts } from '../../../luma/luma-unread'
import { lumaBalance, lumaUsage } from '../../../luma/luma-usage'
import { isAgentRpcCaller } from '../callers/rpc-caller-identity'
import { defineMethod, defineStreamingMethod, InvalidArgumentError, notShared, type RpcContext } from '../core'
import { live } from './luma'

const access = notShared('workspace')

/** The installer keeps the version before until the new one's own page is up and has got through to here. */
function tellInstaller(): void {
  const path = process.env.LUMA_UPDATE_READY
  delete process.env.LUMA_UPDATE_READY
  if (path) {
    void writeFile(path, '1').catch((error: unknown) => console.warn('[luma] the installer was not told', error))
  }
}

function ownerOnly({ caller }: RpcContext): void {
  if (isAgentRpcCaller(caller)) {
    throw new InvalidArgumentError('只有主人能在 Kopu 里用。')
  }
}

export const LUMA_VIEW_METHODS = [
defineStreamingMethod({
 name:'luma.pages.subscribe', ...access, params:PageQuery,
 handler:(query,context,emit)=>{ownerOnly(context);return live(context,emit,()=>pageFeed(query))}
}),
defineMethod({
 name:'luma.pages.edit',...access,params:PageEdit,
 handler:async(edit,context)=>{ownerOnly(context);return editPage(edit)}
}),
defineMethod({
 name:'luma.pages.export',...access,params:PageExport,
 handler:async(query,context)=>{ownerOnly(context);const {current}=await pageFeed(query)
 if(!current||current.rev!==query.rev) throw new InvalidArgumentError('页面刚改过，请再导出一次。')
 return {content:pageBytes(current,query.format).toString('base64')}}
}),
  defineMethod({
    name: 'luma.bot.card',
    ...access,
    params: LumaBotRef,
    handler: async ({ botId }, context): Promise<LumaBotCard> => {
      ownerOnly(context)
      const bot = context.runtime.bots.list().find(({ id }) => id === botId)
      if (!bot) {
        throw new InvalidArgumentError('这个 Bot 已经不在了。')
      }
      return botCard(bot)
    }
  }),
  defineMethod({
    name: 'luma.groups.list',
    ...access,
    params: null,
    handler: async (): Promise<{ groups: LumaGroup[] }> => ({ groups: await lumaGroups() })
  }),
  defineMethod({
    name: 'luma.groups.change',
    ...access,
    params: LumaGroupChange,
    handler: async (change, context): Promise<{ groups: LumaGroup[] }> => {
      ownerOnly(context)
      return { groups: await setGroups(change) }
    }
  }),
  defineMethod({
    name: 'luma.unread.read',
    ...access,
    params: LumaUnreadRead,
    handler: ({ since }, context) => {
      ownerOnly(context)
      return { counts: unreadCounts(context.runtime.bots.list(), since) }
    }
  }),
  defineStreamingMethod({
    name: 'luma.exchanges.subscribe',
    ...access,
    params: LumaChat,
    handler: ({ sessionId }, context, emit) => {
      ownerOnly(context)
      return live(context, emit, async () => ({ exchanges: await exchangesOf(context.runtime, sessionId) }))
    }
  }),
  defineMethod({
    name: 'luma.limits.list',
    ...access,
    params: null,
    handler: async (_params, context): Promise<{ waits: LumaLimitWait[] }> => {
      ownerOnly(context)
      return { waits: limitWaits(context.runtime) }
    }
  }),
  defineStreamingMethod({
    name: 'luma.limits.subscribe',
    ...access,
    params: null,
    handler: (_params, context, emit) => {
      ownerOnly(context)
      tellInstaller()
      return live(context, emit, () => Promise.resolve({ waits: limitWaits(context.runtime) }))
    }
  }),
  defineMethod({
    name: 'luma.timers.stopped',
    ...access,
    params: null,
    handler: async (_params, context): Promise<{ stopped: LumaStoppedTimers }> => {
      ownerOnly(context)
      return { stopped: await stoppedTimers() }
    }
  }),
  defineStreamingMethod({
    name: 'luma.cards.subscribe',
    ...access,
    params: LumaChat,
    handler: ({ sessionId }, context, emit) => {
      ownerOnly(context)
      return live(context, emit, () => cardsOf(sessionId))
    }
  }),
  defineMethod({
    name: 'luma.cards.change',
    ...access,
    params: LumaCardChange,
    handler: async (change, context): Promise<{ done: boolean; now: LumaChatCards }> => {
      ownerOnly(context)
      const done = await changeCard(change)
      return { done, now: await cardsOf(change.sessionId) }
    }
  }),
  defineStreamingMethod({
    name: 'luma.files.subscribe',
    ...access,
    params: LumaChat,
    handler: ({ sessionId }, context, emit) => {
      ownerOnly(context)
      return live(context, emit, async (): Promise<{ files: LumaChatFile[] }> => ({
        files: await filesOfChat(context.runtime.bots.list(), sessionId)
      }))
    }
  }),
  defineMethod({
    name: 'luma.files.made',
    ...access,
    params: null,
    handler: async (_params, context): Promise<{ files: LumaMadeFile[] }> => {
      ownerOnly(context)
      return { files: await madeFiles(context.runtime.bots.list()) }
    }
  }),
  defineMethod({
    name: 'luma.files.peek',
    ...access,
    params: LumaFilePeek,
    handler: async ({ path }, context): Promise<{ peek: LumaPeek | null }> => {
      ownerOnly(context)
      return { peek: isMade(path) ? await peekFile(path) : null }
    }
  }),
  defineMethod({
    name: 'luma.files.program',
    ...access,
    params: LumaFilePeek,
    handler: async ({ path }, context): Promise<{ name: string | null }> => {
      ownerOnly(context)
      return { name: await defaultProgram(path) }
    }
  }),
  defineMethod({
    name: 'luma.files.pick-program',
    ...access,
    params: LumaFilePeek,
    handler: async ({ path }, context): Promise<Record<string, never>> => {
      ownerOnly(context)
      await pickProgram(path)
      return {}
    }
  }),
  defineMethod({
    name: 'luma.usage.read',
    ...access,
    params: null,
    handler: (_params, context) => {
      ownerOnly(context)
      return lumaUsage(context.runtime)
    }
  }),
  defineMethod({
    name: 'luma.usage.balance',
    ...access,
    params: null,
    handler: (_params, context) => {
      ownerOnly(context)
      return lumaBalance()
    }
  })
] as const
