import { useEffect, useState } from 'react'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import type { ProviderRateLimits, RateLimitWindow } from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { USAGE_DAYS, type LumaBalance, type LumaUsage } from '../../../../shared/luma/views'
import { useLumaAccounts } from '../backend/accounts'
import { lumaUsageCalls } from '../backend/luma-calls'
import { LumaAvatar } from '../bots/LumaAvatar'
import { clock } from '../chat/failure-words'
import { showLumaPage } from '../state/view'
import { LumaPageFrame, type LumaPageProps } from './LumaPageFrame'

const WEEK = 7
const SIGNS: Record<string, string> = { CNY: '¥', USD: '$' }

export function tokenWords(count: number): string {
  const short = (value: number): string => String(Number(value.toFixed(value < 100 ? 1 : 0)))
  return count >= 99_950_000 ? `${short(count / 1e8)} 亿` : count >= 10_000 ? `${short(count / 1e4)} 万` : String(count)
}

/** The last days, oldest first, as `2026-12-25`. */
function lastDays(count: number, now = new Date()): string[] {
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (count - 1 - index))
    return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, '0')).join('-')
  })
}
const dayWords = (day: string): string => `${Number(day.slice(5, 7))}月${Number(day.slice(8))}日`

const BALANCE_WORDS: Record<Exclude<LumaBalance['state'], 'ok'>, string> = {
  'no-key': '未填写密钥',
  refused: '密钥已失效',
  failed: '暂时无法查询'
}

function Balance({ balance }: { balance: LumaBalance | null }): React.JSX.Element {
  return (
    <div>
      <small>DeepSeek 余额</small>
      <b data-words={balance?.state === 'ok' ? undefined : ''}>
        {balance === null
          ? '…'
          : balance.state === 'ok'
            ? balance.entries.map(({ currency, total }) => `${SIGNS[currency] ?? `${currency} `}${total.toFixed(2)}`).join(' ')
            : BALANCE_WORDS[balance.state]}
      </b>
      {balance?.state === 'ok' && !balance.enough ? <small>余额不足，请前往 DeepSeek 充值</small> : null}
      {balance?.state === 'no-key' || balance?.state === 'refused' ? (
        <button type="button" onClick={() => showLumaPage({ kind: 'links', tab: 'accounts' })}>
          在「连接」中填写密钥
        </button>
      ) : null}
    </div>
  )
}

function Days({ days }: { days: readonly { day: string; tokens: number }[] }): React.JSX.Element {
  const most = Math.max(1, ...days.map(({ tokens }) => tokens))
  return (
    <ol className="lm-days" aria-label={`最近 ${days.length} 天每日用量`}>
      {days.map(({ day, tokens }, index) => (
        <li key={day} tabIndex={0} aria-label={`${dayWords(day)}，${tokenWords(tokens)} token`}>
          <span className="lm-days-tip" aria-hidden>
            {dayWords(day)}
            <b>{tokenWords(tokens)}</b>
          </span>
          <i style={{ height: tokens === 0 ? 0 : `max(3px, ${(tokens / most) * 100}%)` }} />
          <small aria-hidden>{index === days.length - 1 ? '今天' : index % 4 === 1 ? dayWords(day) : ''}</small>
        </li>
      ))}
    </ol>
  )
}

function Plan({ name, limits }: { name: string; limits: ProviderRateLimits | null }): React.JSX.Element | null {
  const windows: [string, RateLimitWindow | null | undefined][] = [
    ['5 小时', limits?.session],
    ['一周', limits?.weekly]
  ]
  const known = windows.flatMap(([label, window]) => (window ? [{ label, window }] : []))
  return known.length === 0 ? null : (
    <>
      <h3>{name}的额度</h3>
      <div className="lm-set-rows">
        {known.map(({ label, window }) => (
          <div key={label} className="lm-set-row">
            <span>
              <b>{label}内已用 {Math.round(window.usedPercent)}%</b>
              {window.resetsAt ? <small>{clock(window.resetsAt)}重置</small> : null}
            </span>
            <span className="lm-meter" aria-hidden>
              <i style={{ width: `${Math.min(100, window.usedPercent)}%` }} />
            </span>
          </div>
        ))}
      </div>
    </>
  )
}

export function UsagePage({ bots }: LumaPageProps): React.JSX.Element {
  const [usage, setUsage] = useState<LumaUsage | 'failed' | null>(null)
  const [balance, setBalance] = useState<LumaBalance | null>(null)
  const limits = useAppStoreKey('rateLimits')
  const accounts = useLumaAccounts()
  useEffect(() => {
    lumaUsageCalls.read().then(setUsage, (error: unknown) => {
      console.error('[luma] usage could not be read', error)
      setUsage('failed')
    })
    lumaUsageCalls.balance().then(setBalance, () => setBalance({ state: 'failed' }))
  }, [])
  const rows = usage === null || usage === 'failed' ? [] : usage.days
  const days = lastDays(USAGE_DAYS)
  const sum = (from: string, botId?: string | null): number =>
    rows
      .filter((row) => row.day >= from && (botId === undefined || row.botId === botId))
      .reduce((total, { tokens }) => total + tokens, 0)
  const weekFrom = days[days.length - WEEK]!
  const week = sum(weekFrom)
  const known = new Set(bots.map(({ id }) => id))
  const others = rows
    .filter(({ day, botId }) => day >= weekFrom && !(botId && known.has(botId)))
    .reduce((total, { tokens }) => total + tokens, 0)
  const byBot = [
    ...bots.map((bot) => ({ key: bot.id, bot, name: bot.name, tokens: sum(weekFrom, bot.id) })),
    { key: 'others', bot: null, name: '已删除的 Bot 和其他', tokens: others }
  ]
    .filter(({ tokens }) => tokens > 0)
    .toSorted((a, b) => b.tokens - a.tokens)
  const most = Math.max(1, ...byBot.map(({ tokens }) => tokens))
  return (
    <LumaPageFrame title="用量">
      <div className="lm-sums">
        <Balance balance={balance} />
        <div>
          <small>今天</small>
          <b>{usage === null ? '…' : tokenWords(sum(days.at(-1)!))}</b>
        </div>
        <div>
          <small>最近 7 天</small>
          <b>{usage === null ? '…' : tokenWords(week)}</b>
        </div>
      </div>
      <h3>每日用量</h3>
      {usage === 'failed' ? (
        <p role="alert">加载失败，请重新打开此页。</p>
      ) : (
        <>
          <p>数据来自 DeepSeek，单位为 token。重复内容的单价较低，用量与费用不一定成正比。</p>
          <Days days={days.map((day) => ({ day, tokens: rows.filter((row) => row.day === day).reduce((total, { tokens }) => total + tokens, 0) }))} />
        </>
      )}
      {byBot.length > 0 ? (
        <>
          <h3>最近 7 天各 Bot 用量</h3>
          <div className="lm-set-rows">
            {byBot.map(({ key, bot, name, tokens }) => (
              <div key={key} className="lm-set-row lm-share">
                {bot ? <LumaAvatar bot={bot} size={32} /> : null}
                <span>
                  <b>{name}</b>
                  <span className="lm-meter" aria-hidden>
                    <i style={{ width: `${(tokens / most) * 100}%` }} />
                  </span>
                </span>
                <em>{tokenWords(tokens)}</em>
              </div>
            ))}
          </div>
        </>
      ) : null}
      {accounts.codex.state === 'in' || accounts.codex.state === 'limited' ? (
        <Plan name="ChatGPT" limits={limits.codex} />
      ) : null}
      {accounts.antigravity.state === 'in' || accounts.antigravity.state === 'limited' ? (
        <Plan name="Antigravity" limits={limits.antigravity} />
      ) : null}
    </LumaPageFrame>
  )
}
