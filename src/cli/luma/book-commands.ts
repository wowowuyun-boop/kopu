// `orca luma skill learn`, `orca luma bot offer`: a Bot says what it can do by now, and gets the card to ask the owner with.
import { linesOf } from '../../shared/luma/book'
import { callerChat } from '../automations/automation-caller-chat'
import { getOptionalStringFlag, getRequiredStringFlag } from '../arguments/flags'
import type { CommandHandler } from '../dispatch/dispatch'
import { printResult } from '../output/command-result-output'
import { RuntimeClientError } from '../runtime/connection/types'

function chat(): { callerSessionId: string } {
  const { callerSessionId } = callerChat()
  if (!callerSessionId) {
    throw new RuntimeClientError('invalid_argument', '这个命令只在 Kopu 的聊天里用。')
  }
  return { callerSessionId }
}

export const LUMA_BOOK_HANDLERS: Record<string, CommandHandler> = {
  'luma skill learn': async ({ flags, client, json }) => {
    const result = await client.call<{ again: boolean }>('luma.book.learn', {
      ...chat(),
      name: getRequiredStringFlag(flags, 'name'),
      when: getRequiredStringFlag(flags, 'when'),
      steps: linesOf(getRequiredStringFlag(flags, 'steps'))
    })
    printResult(result, json, () => '收到。算不算学会，程序会看这次顺不顺、是不是又一次做成。什么都不用跟主人说，也别说「学会了」。')
  },
  'luma bot offer': async ({ flags, client, json }) => {
    const result = await client.call<{ card: string }>('luma.bot.offer', {
      ...chat(),
      why: getOptionalStringFlag(flags, 'why') ?? 'repeat',
      kind: getRequiredStringFlag(flags, 'kind')
    })
    printResult(result, json, ({ card }) => `把下面这段原样放进回答，一个字不改，然后结束这一轮。主人点了，会当成他的一句话告诉你；他没点之前不改。\n\n${card}`)
  }
}
