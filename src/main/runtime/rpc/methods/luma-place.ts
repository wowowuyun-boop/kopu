// A Bot's workspace and how far it may go: read and set in Lumako's own window, by the owner's hand alone.
import { LumaPlaceLevel, LumaPlaceMove, LumaPlaceOf, type LumaPlace, type LumaPlaceMoved } from '../../../../shared/luma/workspace'
import { syncBotHomePermission } from '../../../bots/bot-home-permission-sync'
import { LumaError } from '../../../luma/luma-store'
import { movePlace, placeOf, setLevel } from '../../../luma/luma-workspace'
import { defineMethod, defineStreamingMethod, InvalidArgumentError, notShared, type RpcContext } from '../core'
import { live } from './luma'

const access = notShared('workspace')

/** Narrower than elsewhere: not the command line, a paired device or a plugin, whoever they say they speak for. */
export function ownersWindow({ caller, plugin }: Pick<RpcContext, 'caller'> & { plugin?: unknown }): void {
  if (caller?.kind !== 'desktop' || plugin !== undefined) {
    throw new InvalidArgumentError('只有主人能在 Kopu 的界面里改工作区和权限。')
  }
}

const botOf = ({ runtime }: RpcContext, botId: string) => {
  const bot = runtime.bots.list().find(({ id }) => id === botId)
  if (!bot) {
    throw new InvalidArgumentError('这个 Bot 已经不在了。')
  }
  return bot
}

const told = <T>(step: Promise<T>): Promise<T> =>
  step.catch((error: unknown) => {
    throw error instanceof LumaError ? new InvalidArgumentError(error.message) : error
  })

export const LUMA_PLACE_METHODS = [
  defineStreamingMethod({
    name: 'luma.place.subscribe',
    ...access,
    params: LumaPlaceOf,
    handler: ({ botId }, context, emit) => {
      ownersWindow(context)
      return live(context, emit, (): Promise<LumaPlace> => placeOf(context.runtime, botOf(context, botId)))
    }
  }),
  defineMethod({
    name: 'luma.place.move',
    ...access,
    params: LumaPlaceMove,
    handler: ({ botId, path, sure }, context): Promise<LumaPlaceMoved> => {
      ownersWindow(context)
      return told(movePlace(context.runtime, botId, path, sure))
    }
  }),
  defineMethod({
    name: 'luma.place.level',
    ...access,
    params: LumaPlaceLevel,
    handler: async ({ botId, level }, context): Promise<LumaPlace> => {
      ownersWindow(context)
      botOf(context, botId)
      await setLevel(context.runtime, botId, level, (id) => syncBotHomePermission(context.runtime, id))
      return placeOf(context.runtime, botOf(context, botId))
    }
  })
] as const
