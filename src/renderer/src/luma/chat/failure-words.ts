// 出错时说人话。拿不准的一律说「没做成，再试一次」，不把内部说法露出来。
import { clock } from '../../../../shared/luma/clock-words'
import { OUT_OF_MONEY } from '../../../../shared/luma/limit-facts'
import { findModelServicePreset } from '../../../../shared/luma/model-service-presets'
import { picksNetwork } from '../state/edition'
import { DEEPSEEK_OFFICIAL_PROVIDER } from '../backend/dsh-model-groups'
import type { AgentSessionFailureFact } from '../../../../shared/agent-session/failures/agent-session-failure'

export { clock }

/** A time line in the chat: today's needs no evening wording. */
export const chatTime = (at: number, now = Date.now()): string => clock(at, now).replace('今晚', '今天')

const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

/** The day alone, as a list says it. */
export function chatDay(at: number, now = Date.now()): string {
  const date = new Date(at)
  const days = Math.round(
    (new Date(now).setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 86_400_000
  )
  return days <= 0
    ? '今天'
    : days === 1
      ? '昨天'
      : days < 7
        ? WEEK[date.getDay()]!
        : `${date.getMonth() + 1} 月 ${date.getDate()} 日`
}

/** Nobody knows why. */
export const UNKNOWN = '任务失败，请重试。'
const OFFLINE = '无法连接网络。请检查网络或代理软件后重新发送。'
/** Money does not come back by the clock, so nothing goes on by itself. */
export const NO_MONEY = '余额不足，请充值后重试。'
const PROXY_OFF = '代理未启动，请启动 v2rayN。'
/** Too many calls at once: the service is busy, and nobody's allowance is used up. */
export const BUSY = '模型服务繁忙，请稍后重试或更换模型。'
const NO_MODEL = '当前模型不可用，请切换模型，或在「连接」中检查模型服务。'
const SIGNED_OUT = '未登录或登录已过期，请在「连接」中重新登录。'
const BAD_KEY = '账号未登录或密钥已失效，请在「连接」中检查账号。'
/** Where the way online is the user's own choice; its card has a button that goes there. */
export const NO_LINE = '无法连接网络。请检查网络或代理软件后重试。'

/** A turn that failed with only the account's own English to say why. */
export function failedTurnWords(raw: string): string {
  if (raw.includes('代理连不上')) {
    return NO_LINE
  }
  if (raw.includes('代理没有打开')) {
    return PROXY_OFF
  }
  if (OUT_OF_MONEY.test(raw)) {
    return NO_MONEY
  }
  // First, as services give a used-up allowance the same 429.
  if (/quota|usage[\s_-]*limit|insufficient[\s_-]*credits?|额度|配额/i.test(raw)) {
    return '额度已用完，请稍后重试或切换账号。'
  }
  if (/rate[\s_-]*limit|model_cooldown|too many requests|\b429\b/i.test(raw)) {
    return BUSY
  }
  if (/unauthori[sz]ed|api key|authenticat|not (?:logged|signed) in|\b(401|403)\b/i.test(raw)) {
    return BAD_KEY
  }
  if (/transport|network|connect|proxy|socket|fetch failed|timed? ?out|ECONN|ENOTFOUND/i.test(raw)) {
    return picksNetwork() ? NO_LINE : OFFLINE
  }
  return UNKNOWN
}

/** Whether saying the same thing once more can help: not when an account, a limit or the chat's length is in the way. */
export const canTryAgain = (fact: AgentSessionFailureFact): boolean =>
  fact.kind === 'providerUnavailable' || fact.kind === 'usageLimitReached' || fact.kind === 'antigravityAuthUnreachable' || humanFailure(fact) === UNKNOWN
export const canTryRawAgain = (raw: string): boolean => [UNKNOWN, OFFLINE, NO_LINE, PROXY_OFF, NO_MONEY].includes(failedTurnWords(raw))

/** The service whose key is missing, by the id DSH calls it. */
export const keylessService = (raw: string | undefined): string | undefined =>
  /no (?:api key|credential) for provider route "([^"]+)"/i.exec(raw ?? '')?.[1]
/** `name`: what the owner called it, for one of their own. */
export function noKeyWords(service: string, name?: string): string {
  const known = service === DEEPSEEK_OFFICIAL_PROVIDER ? 'DeepSeek' : findModelServicePreset(service)?.name
  const who = known ?? (name ? `「${name}」` : '所选模型服务')
  return `${who}${/\w$/.test(who) ? ' ' : ''}未填写密钥，请在「连接」中填写。`
}

/** Null: nothing went wrong that the owner needs to hear about. */
export function humanFailure(fact: AgentSessionFailureFact): string | null {
  switch (fact.kind) {
    // One with a time to come back has a card of its own (LumaLimitCard).
    case 'usageLimitReached':
      return NO_MONEY
    case 'notSignedIn': {
      const service = keylessService(fact.detail?.text)
      return service
        ? noKeyWords(service)
        : /api[\s_-]?key|\b401\b/i.test(fact.detail?.text ?? '')
          ? BAD_KEY
          : SIGNED_OUT
    }
    case 'claudeAccountSetupFailed':
    case 'claudeAccountFolderMissing':
    case 'historyInOtherAccount':
      return SIGNED_OUT
    case 'agentSwitchFailed':
      return fact.agentSwitch?.cause === 'noAccount'
        ? '所选模型的账号未登录，当前对话继续使用原模型。请在「连接」中登录。'
        : '切换失败，当前对话继续使用原模型。'
    case 'providerRejected':
      return /unknown model option/i.test(fact.detail?.text ?? '') ? NO_MODEL : UNKNOWN
    case 'antigravityAuthUnreachable':
    case 'providerUnavailable':
      return picksNetwork() ? NO_LINE : '无法连接网络。请检查网络或代理软件后重试。'
    case 'cliMissing':
    case 'runtimeNotInstalled':
    case 'agentCommandNotRunnable':
      return '缺少账号所需程序，请在「连接」中安装。'
    case 'modelUnavailable':
    case 'modelNotSelected':
      return NO_MODEL
    case 'contextFull':
    case 'historyTooLarge':
      return '对话过长，请新建对话。'
    case 'attachmentInvalid':
    case 'attachmentUnreadable':
      return '文件读取失败，请检查访问权限。'
    case 'queueFull':
      return '排队消息过多，请稍后重试。'
    case 'providerRetrying':
    case 'cancelled':
    case 'hostStopped':
    case 'sessionRestoredWithHistory':
    case 'sessionReplacedForMcpServers':
    case 'sessionBackendChanged':
    case 'compactionFailed':
    case 'compactionUnconfirmed':
    case 'stopRefused':
    case 'cancelUnconfirmed':
    case 'commandRefused':
    case 'commandUnavailable':
      return null
    case 'sessionNotRestored':
      return '连接中断，部分对话内容可能缺失。'
    default:
      return UNKNOWN
  }
}
