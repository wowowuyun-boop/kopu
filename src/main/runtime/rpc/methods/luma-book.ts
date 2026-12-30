// A Bot's skills and rules, and Bots just made. A Bot may say what it can do and ask about a new Bot; everything that
// changes a rule, a skill, or whether a Bot is there is for the owner's hand in Lumako's own window.
import {
  LumaBookChange,
  LumaBookOf,
  LumaBotOffer,
  LumaMadeAccept,
  LumaMadeKeep,
  LumaMadeRef,
  LumaSkillTry,
  type LumaBook,
  type LumaMade
} from '../../../../shared/luma/book'
import {
  LumaConnectAnswer,
  LumaConnectAsk,
  LumaConnectRef,
  type LumaConnectCard,
  type LumaConnectOffer
} from '../../../../shared/luma/connect-card'
import { bookOf, changeBook } from '../../../luma/luma-book'
import { askToMake } from '../../../luma/luma-bot-maker'
import { answerConnectCard, offerConnect, readConnectCard } from '../../../luma/luma-connect-cards'
import { trySkill } from '../../../luma/luma-learn'
import { acceptMade, bringBack, declineMade, keepMade, keepMadeByBotId, readMade } from '../../../luma/luma-made-bots'
import { reachOf } from '../../../luma/luma-reach'
import { LumaError } from '../../../luma/luma-store'
import { isAgentRpcCaller } from '../callers/rpc-caller-identity'
import { defineMethod, InvalidArgumentError, notShared, type RpcContext } from '../core'

const access = notShared('workspace')

/** Not a Bot, not the command line, a paired device or a plugin, whoever they say they speak for. */
export function byOwnersHand({ caller, plugin }: Pick<RpcContext, 'caller'> & { plugin?: unknown }): void {
  if (caller?.kind !== 'desktop' || plugin !== undefined) {
    throw new InvalidArgumentError('只有主人能在 Kopu 的界面里做这个。')
  }
}

const told = <T>(step: Promise<T>): Promise<T> =>
  step.catch((error: unknown) => {
    throw error instanceof LumaError ? new InvalidArgumentError(error.message) : error
  })

async function read({ runtime }: Pick<RpcContext, 'runtime'>, botId: string): Promise<LumaBook> {
  const bot = runtime.bots.list().find(({ id }) => id === botId)
  if (!bot) {
    throw new InvalidArgumentError('这个 Bot 已经不在了。')
  }
  const [{ skills, rules }, reach] = await Promise.all([bookOf(botId), reachOf(runtime, bot)])
  // A deleted one is gone for the page; one taken back stays, as its line in the chat can bring it back.
  return { skills, rules, reach }
}

export const LUMA_BOOK_METHODS = [
  defineMethod({
    name: 'luma.book.read',
    ...access,
    params: LumaBookOf,
    handler: ({ botId }, context): Promise<LumaBook> => {
      byOwnersHand(context)
      return read(context, botId)
    }
  }),
  defineMethod({
    name: 'luma.book.change',
    ...access,
    params: LumaBookChange,
    handler: async (change, context): Promise<LumaBook> => {
      byOwnersHand(context)
      await read(context, change.botId)
      await told(changeBook(change))
      return read(context, change.botId)
    }
  }),
  defineMethod({
    name: 'luma.book.learn',
    ...access,
    params: LumaSkillTry,
    handler: ({ callerSessionId, ...skill }, { runtime }) => told(trySkill(runtime, { sessionId: callerSessionId, ...skill }))
  }),
  defineMethod({
    name: 'luma.bot.offer',
    ...access,
    params: LumaBotOffer,
    handler: ({ callerSessionId, ...offer }, { runtime }) => told(askToMake(runtime, { sessionId: callerSessionId, ...offer }))
  }),
  defineMethod({
    name: 'luma.bot.made',
    ...access,
    params: LumaMadeRef,
    handler: ({ id }, context): Promise<LumaMade> => {
      byOwnersHand(context)
      return told(readMade(context.runtime, id))
    }
  }),
  defineMethod({
    name: 'luma.bot.accept',
    ...access,
    params: LumaMadeAccept,
    handler: ({ id, agent }, context): Promise<LumaMade> => {
      byOwnersHand(context)
      return told(acceptMade(context.runtime, id, agent))
    }
  }),
  defineMethod({
    name: 'luma.bot.decline',
    ...access,
    params: LumaMadeRef,
    handler: ({ id }, context): Promise<LumaMade> => {
      byOwnersHand(context)
      return told(declineMade(context.runtime, id))
    }
  }),
  defineMethod({
    name: 'luma.connect.offer',
    ...access,
    params: LumaConnectAsk,
    handler: ({ callerSessionId, app }, { runtime }): Promise<LumaConnectOffer> =>
      told(offerConnect(runtime, { sessionId: callerSessionId, app }))
  }),
  defineMethod({
    name: 'luma.connect.card',
    ...access,
    params: LumaConnectRef,
    handler: ({ id }, context): Promise<LumaConnectCard> => {
      byOwnersHand(context)
      return told(readConnectCard(id))
    }
  }),
  defineMethod({
    name: 'luma.connect.answer',
    ...access,
    params: LumaConnectAnswer,
    handler: ({ id, answer, pressed }, context): Promise<LumaConnectCard> => {
      byOwnersHand(context)
      return told(answerConnectCard(context.runtime, id, answer, pressed))
    }
  }),
  /** Before the window deletes it the way it always does. */
  defineMethod({
    name: 'luma.bot.keep',
    ...access,
    params: LumaMadeKeep,
    handler: async (params, context) => {
      byOwnersHand(context)
      if ('id' in params) {
        await told(keepMade(context.runtime, params.id))
      } else {
        await told(keepMadeByBotId(context.runtime, params.botId))
      }
      return { kept: true }
    }
  }),
  defineMethod({
    name: 'luma.bot.back',
    ...access,
    params: LumaMadeRef,
    handler: ({ id }, context): Promise<LumaMade> => {
      byOwnersHand(context)
      return told(bringBack(context.runtime, id))
    }
  })
] as const

/** Orca's own ways to make a Bot, which any agent's command line reaches. In Lumako only 全能王 makes them, by
 *  `luma.bot.make`; an agent that goes round it is told so. */
const MAKES = new Set(['bots.create', 'bots.createOffer', 'bots.offer.create'])
export const withoutAgentMakers = <T extends { name: string }>(methods: readonly T[]): T[] =>
  methods.map((method) => {
    if (!process.env.LUMA_ROOT || !MAKES.has(method.name) || !('handler' in method) || typeof method.handler !== 'function') {
      return method
    }
    const { handler } = method
    return {
      ...method,
      handler: (params: unknown, context: RpcContext, ...rest: unknown[]): unknown => {
        if (isAgentRpcCaller(context.caller)) {
          throw new InvalidArgumentError('建 Bot 只有同伴名单里写的那个能做，用 orca luma bot make。别的 Bot 都不行。')
        }
        return handler.call(method, params, context, ...rest)
      }
    }
  })
