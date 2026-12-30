import { afterEach, expect, it, vi } from 'vitest'

const sendToChat = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => undefined))
vi.mock('../../../bots/bot-chat-session', () => ({ runtimeBotChats: () => ({ sendToChat }) }))
const dshAnswers = vi.hoisted(() => vi.fn(async () => true))
vi.mock('../../../luma/luma-model-services', () => ({ dshAnswers }))
vi.mock('./bots-caller-gates', () => ({ ownerOnly: () => undefined }))
import { BOT_CREATE_METHOD } from './bots-create'
import { carriesBotFirstRunRules } from '../../../bots/bot-turn-first-run'
import { KOPU_GREETING_KICKOFF } from '../../../../shared/bot-created-kickoff'

afterEach(() => {
  vi.unstubAllEnvs()
  sendToChat.mockClear()
})
const make = (made: object = {}) =>
  BOT_CREATE_METHOD.handler(
    { name: '小蓝' } as never,
    { runtime: { bots: { assertEnabled: () => undefined, create: async () => ({ id: 'b1', name: '小蓝', ...made }) } } } as never
  )

it('has a new Bot of Kopu say hello and nothing more, unless it has a Bot to bring over', async () => {
  vi.stubEnv('LUMA_ROOT', 'C:\\kopu')
  await make()
  expect(sendToChat).toHaveBeenLastCalledWith('b1', 'owner', KOPU_GREETING_KICKOFF, 'bot-created')
  expect(carriesBotFirstRunRules({ origin: 'bot-created' })).toBe(false)
  expect(carriesBotFirstRunRules({})).toBe(true)
  await make({ importedFrom: { app: 'other', agent: 'a', name: 'n' } })
  expect(sendToChat).not.toHaveBeenLastCalledWith('b1', 'owner', KOPU_GREETING_KICKOFF, 'bot-created')
})
it('begins no chat while no model answers, which would hold it to none', async () => {
  vi.stubEnv('LUMA_ROOT', 'C:\\kopu')
  dshAnswers.mockResolvedValueOnce(false)
  await make({ agent: 'dsh' })
  expect(sendToChat).not.toHaveBeenCalled()
  await make({ agent: 'dsh' })
  expect(sendToChat).toHaveBeenCalledTimes(1)
})
it('still lets a new bot of Orca speak first', async () => {
  vi.stubEnv('LUMA_ROOT', '')
  await make()
  expect(sendToChat).toHaveBeenCalledTimes(1)
})
