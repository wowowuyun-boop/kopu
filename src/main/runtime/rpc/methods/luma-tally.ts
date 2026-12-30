// What Bots keep count of. A Bot writes in its own record and may ask about any; the window reads one whole and passes on
// the owner's presses. Which Bot, whose words and what it all comes to is settled in luma-tally.ts, not by the caller.
import { LumaTallyLook, LumaTallyPress, LumaTallyRead, LumaTallyWrite } from '../../../../shared/luma/tally/tally-contract'
import { LumaError } from '../../../luma/luma-store'
import { lookTally, pressTally, readTally, writeTally } from '../../../luma/luma-tally'
import { defineMethod, InvalidArgumentError, notShared, type RpcContext } from '../core'

const access = notShared('workspace')

/** Not a Bot, not the command line, a paired device or a plugin, whoever they say they speak for. */
function ownersWindow({ caller, plugin }: Pick<RpcContext, 'caller'> & { plugin?: unknown }): void {
  if (caller?.kind !== 'desktop' || plugin !== undefined) {
    throw new InvalidArgumentError('只有主人能在 Kopu 的界面里做这个。')
  }
}
const told = <T>(step: Promise<T>): Promise<T> =>
  step.catch((error: unknown) => {
    throw error instanceof LumaError ? new InvalidArgumentError(error.message) : error
  })

export const LUMA_TALLY_METHODS = [
  defineMethod({
    name: 'luma.tally.write',
    ...access,
    params: LumaTallyWrite,
    handler: (write, { runtime }) => told(writeTally(runtime, write))
  }),
  defineMethod({
    name: 'luma.tally.look',
    ...access,
    params: LumaTallyLook,
    handler: (look, { runtime }) => told(lookTally(runtime, look))
  }),
  defineMethod({
    name: 'luma.tally.read',
    ...access,
    params: LumaTallyRead,
    handler: async ({ botId }, context) => {
      ownersWindow(context)
      return told(readTally(botId))
    }
  }),
  defineMethod({
    name: 'luma.tally.press',
    ...access,
    params: LumaTallyPress,
    handler: async (press, context) => {
      ownersWindow(context)
      return told(pressTally(press))
    }
  })
] as const
