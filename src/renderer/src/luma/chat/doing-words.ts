// 忙的时候只说这几句固定的话：搜什么、看哪个文件、开哪个网页都不说。
import type { NativeChatMessage, NativeChatToolCallBlock } from '../../../../shared/native-chat/native-chat-types'
import { readStep, stepOf, type StepKind } from './step-words'

const THINKS = '正在思考'
const NOW: Record<StepKind, string> = {
  page: '正在查看网页',
  browse: '正在查看网页',
  search: '正在搜索',
  find: '正在查看资料',
  read: '正在查看资料',
  skill: '正在查看资料',
  recall: '正在查看资料',
  write: '正在编写内容',
  card: '正在生成内容',
  image: '正在生成内容',
  ask: '正在询问其他 Bot',
  reply: '正在回复',
  delegate: '正在处理',
  plan: '正在处理',
  other: '正在处理'
}
const BUSY = new Set([429, 503, 529])

/** The model's service turned the request down and it is being asked again; anything newer ends that. */
function retryWords(message: NativeChatMessage | undefined): string | null {
  const last = message?.blocks.at(-1)
  const failure = last?.type === 'text' ? last.failure : undefined
  if (failure?.kind !== 'providerRetrying') {
    return null
  }
  const { error, status } = failure.retry ?? {}
  return error === 'rate_limit' || error === 'overloaded' || BUSY.has(status ?? 0)
    ? '模型服务繁忙，正在重试'
    : '连接不稳定，正在重试'
}

/** What the running turn is doing now, from its newest known step. */
export function doingWords(messages: readonly NativeChatMessage[]): string {
  const retrying = retryWords(messages.at(-1))
  if (retrying) {
    return retrying
  }
  let newest: NativeChatToolCallBlock | undefined
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i]!
    // Thinking again, after its last step.
    if (message.role === 'user' || message.role === 'reasoning') {
      break
    }
    const calls = message.blocks.filter((block) => block.type === 'tool-call')
    // Of several at once, one that still runs.
    const running = calls.findLast(({ state }) => state === 'running')
    if (running) {
      return NOW[stepOf(running).kind]
    }
    newest ??= calls.at(-1)
  }
  return newest ? NOW[stepOf(newest).kind] : THINKS
}

/** The same for a chat that is not open, from the one line its status keeps. */
export const doingElsewhere = (tool: string | undefined, input: string | undefined): string =>
  tool ? NOW[readStep({ name: tool, input: input ?? '' }).kind] : '正在回复'
