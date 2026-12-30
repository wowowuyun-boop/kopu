// 输入框里的模型和思考强度：显示的就是下一句会用的。换成别家时用上游的「对话中换服务」，下一句在同一对话里换过去。
import { toast } from 'sonner'
import { useLumaAgentMenu } from '../backend/agent-menu'
import type { NativeChatHarnessSwitchControl } from '@/components/native-chat/session/options/structured/use-native-chat-harness-switch'
import type { SessionOptionDescriptor } from '../../../../shared/native-chat/input/native-chat-session-options'
import { isBotAgent, type Bot, type BotAgent } from '../../../../shared/bot-types'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { lumaAgentName, useLumaAccounts } from '../backend/accounts'
import { useLumaModels } from '../backend/models'
import { BotModel } from './BotModel'
import { formatAwaySaveFailure } from './bot-panel-save'
import { botSaver } from './bot-saver'
import { effortAfter } from './efforts'
import { lumaError } from './bot-actions'

const AFTER_TASK = '新设置将在当前任务完成后生效。'

type Choice = { agent: BotAgent; model: string | undefined; effort: string | undefined }

const valueIn = (options: readonly SessionOptionDescriptor[], id: string): string | undefined => {
  const kind = options.find((option) => option.id === id)?.kind
  return kind?.type === 'select' ? kind.currentValue : undefined
}

export function BoxModel({
  bot,
  chatAgent,
  switcher,
  options,
  setOption,
  working
}: {
  bot: Bot
  /** The account this chat runs on now. */
  chatAgent: string
  switcher: NativeChatHarnessSwitchControl | null
  /** This chat's own model and effort. */
  options: readonly SessionOptionDescriptor[]
  setOption: (id: string, value: string) => Promise<unknown>
  working: boolean
}): React.JSX.Element {
  const menu = useLumaAgentMenu(LOCAL_EXECUTION_HOST_ID, true, bot.agent, true)
  const accounts = useLumaAccounts()
  const pending = switcher?.pendingSwitch ?? null
  const agent = [pending?.agent ?? chatAgent].find(isBotAgent)
  const { model, effort } =
    pending ??
    (bot.agent === chatAgent
      ? { model: bot.launch?.model, effort: bot.launch?.options?.effort }
      : { model: valueIn(options, 'model'), effort: valueIn(options, 'effort') })
  const models = useLumaModels(agent ?? null)

  const save = async (next: Choice): Promise<void> => {
    const other = next.agent !== chatAgent
    if (other || pending) {
      const picked = { ...(next.model ? { model: next.model } : {}), ...(next.effort ? { effort: next.effort } : {}) }
      if (!(await switcher?.switchTo(next.agent, other ? picked : undefined))) {
        toast.error(`切换失败，当前对话继续使用${agent ? lumaAgentName(agent) : '原模型'}。`)
        return
      }
    }
    if (other) {
      if (working) {
        toast(AFTER_TASK)
      }
      return
    }
    // Saving the Bot takes a moment; the chat itself is told first, so a message sent at once is on it already.
    const standard = next.agent === agent ? models.find(({ isDefault }) => isDefault)?.id : undefined
    try {
      for (const [id, value] of [['model', next.model ?? standard], ['effort', next.effort]] as const) {
        if (value && value !== valueIn(options, id)) {
          await setOption(id, value)
        }
      }
    } catch (error) {
      lumaError(error)
      return
    }
    if (bot.agent !== chatAgent) {
      return
    }
    // The purpose is neither read nor changed here, so it only has to equal itself.
    const saved = await botSaver.enqueue({ bot, purpose: '' }, { ...next, launchChanged: true })
    if (!saved.ok) {
      if (saved.reverted) {
        toast.error(formatAwaySaveFailure(bot.name, saved.error))
      }
    } else if (working) {
      toast(AFTER_TASK)
    }
  }

  return (
    <BotModel
      look="box"
      choices={menu.choices}
      accounts={accounts}
      agent={agent}
      model={model}
      effort={effort}
      onPick={(nextAgent, nextModel) =>
        void save({
          agent: nextAgent,
          model: nextModel,
          effort: effortAfter(models, { agent, effort }, { agent: nextAgent, model: nextModel })
        })
      }
      onEffort={(next) => (agent ? save({ agent, model, effort: next }) : undefined)}
    />
  )
}
