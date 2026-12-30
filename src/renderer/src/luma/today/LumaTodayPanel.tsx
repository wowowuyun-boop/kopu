// 聊天右边的「今天」独立白卡片：汇聚所有 Bot 的等你决定、正在做、接下来（最近 5 个定时）、刚做好（今天最多 5 个文件）。
// 平时放得下就一直开着（空时也留着），没变化不重画，事项做完时平滑收起而不是突然消失。
import { memo } from 'react'
import { useAppStore } from '@/store'
import { chatPaneKey } from '../../../../shared/agent-session/view/structured-agent-session-projection'
import type { Bot } from '../../../../shared/bot-types'
import { openLumaBot, openLumaChat } from '../bots/bot-actions'
import { LumaAvatar } from '../bots/LumaAvatar'
import type { PanelEnterMode } from '../bots/LumaBotPanel'
import { doingElsewhere } from '../chat/doing-words'
import { useHeldWords } from '../chat/LumaJobCard'
import { LumaFileIcon, LumaIcon } from '../icons'
import { openLumaFile, placeOf } from '../open/open-actions'
import { showLumaPage } from '../state/view'
import { TodayDecisionItem } from './TodayDecisionItem'
import { TodayWaitItem } from './TodayWaitItem'
import {
  todaySectionVisibility,
  type TodayFileItem,
  type TodayTimerItem,
  type TodayWaitingTarget,
  type TodayWorkingItem
} from './today-data'
import { useCollapsingList } from './use-collapsing-list'

export const LumaTodayPanel = memo(function LumaTodayPanel({
  open,
  overlay,
  bare = false,
  enterMode = 'idle',
  enterSeq = 0,
  current,
  waiting,
  working,
  timers,
  files,
  onClose
}: {
  open: boolean
  overlay: boolean
  /** True when LumaShell owns the outer persistent .lm-right-card container. */
  bare?: boolean
  enterMode?: PanelEnterMode
  enterSeq?: number
  current: Bot | null
  waiting: readonly TodayWaitingTarget[]
  working: readonly TodayWorkingItem[]
  timers: readonly TodayTimerItem[]
  files: readonly TodayFileItem[]
  onClose: () => void
}): React.JSX.Element {
  const waitingRows = useCollapsingList(waiting, (t) => t.key, open)
  const workingRows = useCollapsingList(working, (w) => w.key, open)
  const timerRows = useCollapsingList(timers, (t) => t.id, open)
  const fileRows = useCollapsingList(files, (f) => f.id, open)

  const vis = todaySectionVisibility({
    decisions: waitingRows.length,
    working: workingRows.length,
    timers: timerRows.length,
    files: fileRows.length
  })

  const openWorkChat = (item: TodayWorkingItem): void => {
    if (item.isHome) {
      openLumaBot(item.bot)
    } else {
      openLumaChat(item.bot, item.chatId)
    }
  }

  const openFileItem = (item: TodayFileItem): void => {
    const target = current ?? item.bot
    if (!target) {
      return
    }
    if (!current && item.bot) {
      openLumaBot(item.bot)
    }
    openLumaFile(placeOf(target), item.path)
  }

  const enterAttr = open && enterMode !== 'idle' ? enterMode : undefined
  let staggerIndex = 0
  const nextStagger = (): React.CSSProperties => ({ '--stagger': ++staggerIndex } as React.CSSProperties)

  const panel = (
    <div className="lm-panel">
      <div className="lm-panel-bar lm-drag">
        {overlay ? (
          <button type="button" className="lm-panel-back" onClick={onClose}>
            <LumaIcon name="left" />
            <span>返回</span>
          </button>
        ) : (
          <span />
        )}
        <button
          type="button"
          className="lm-round"
          aria-label="收起动态"
          title="收起"
          onClick={onClose}
        >
          <LumaIcon name="chevronsRight" />
        </button>
      </div>

      <div className="lm-panel-scroll lm-today-scroll">
        <div key={`today-${enterSeq}`} className="lm-panel-root" data-enter={enterAttr}>
          <div className="lm-today-head lm-panel-stagger" style={nextStagger()}>
            <h2>动态</h2>
          </div>

          {vis.isEmpty ? (
            <p className="lm-today-empty lm-panel-stagger" style={nextStagger()}>
              暂无待处理事项
            </p>
          ) : (
            <>
              {open && vis.showDecisions ? (
                <div className="lm-today-asks lm-panel-stagger" style={nextStagger()}>
                  {waitingRows.map(({ key, item: target, exiting }) => (
                    <div
                      key={key}
                      className="lm-today-slot lm-today-ask-slot"
                      data-exiting={exiting ? '' : undefined}
                    >
                      <div>
                        <TodayDecisionItem target={target} />
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}

              {vis.showWorking ? (
                <section
                  className="lm-today-sec lm-panel-stagger"
                  style={nextStagger()}
                  aria-label="正在处理"
                >
                  <h3>正在处理</h3>
                  <div className="lm-today-card">
                    {workingRows.map(({ key, item, exiting }) => (
                      <div
                        key={key}
                        className="lm-today-slot"
                        data-exiting={exiting ? '' : undefined}
                      >
                        <div>
                          {item.wait ? (
                            <TodayWaitItem item={item} wait={item.wait} onOpen={() => openWorkChat(item)} />
                          ) : (
                            <button
                              type="button"
                              className="lm-today-row"
                              tabIndex={exiting ? -1 : undefined}
                              onClick={() => openWorkChat(item)}
                            >
                              <LumaAvatar bot={item.bot} size={28} still />
                              <span className="lm-today-text">
                                <b>{item.title}</b>
                                <small>
                                  {item.title === item.bot.name ? null : `${item.bot.name} · `}
                                  {item.sessionId ? <DoingThere sessionId={item.sessionId} /> : item.detail}
                                </small>
                              </span>
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              ) : null}

              {vis.showTimers ? (
                <section
                  className="lm-today-sec lm-panel-stagger"
                  style={nextStagger()}
                  aria-label="即将执行"
                >
                  <h3>即将执行</h3>
                  <div className="lm-today-card">
                    {timerRows.map(({ key, item: timer, exiting }) => (
                      <div
                        key={key}
                        className="lm-today-slot"
                        data-exiting={exiting ? '' : undefined}
                      >
                        <div>
                          <button
                            type="button"
                            className="lm-today-row"
                            tabIndex={exiting ? -1 : undefined}
                            onClick={() =>
                              showLumaPage({ kind: 'timers', ...(timer.botId ? { bot: timer.botId } : {}) })
                            }
                          >
                            <span className="lm-today-time">
                              <b>{timer.timeText}</b>
                              <small>{timer.dayText}</small>
                            </span>
                            <span className="lm-today-text">
                              <b>{timer.name}</b>
                              {timer.bot ? <small>{timer.bot.name}</small> : null}
                            </span>
                            {timer.bot ? (
                              <span className="lm-today-end">
                                <LumaAvatar bot={timer.bot} size={28} still />
                              </span>
                            ) : null}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              ) : null}

              {vis.showFiles ? (
                <section
                  className="lm-today-sec lm-panel-stagger"
                  style={nextStagger()}
                  aria-label="已完成"
                >
                  <h3>已完成</h3>
                  <div className="lm-today-card">
                    {fileRows.map(({ key, item: file, exiting }) => (
                      <div
                        key={key}
                        className="lm-today-slot"
                        data-exiting={exiting ? '' : undefined}
                      >
                        <div>
                          <button
                            type="button"
                            className="lm-today-row"
                            tabIndex={exiting ? -1 : undefined}
                            onClick={() => openFileItem(file)}
                          >
                            {file.bot ? (
                              <LumaAvatar bot={file.bot} size={28} still />
                            ) : (
                              <span className="lm-today-ficon">
                                <LumaFileIcon path={file.path} />
                              </span>
                            )}
                            <span className="lm-today-text">
                              <b>{file.name}</b>
                              <small>
                                {file.bot ? `${file.bot.name} · ` : null}
                                {file.kindLabel}
                              </small>
                            </span>
                            <time className="lm-today-at">{file.timeText}</time>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              ) : null}
            </>
          )}
        </div>
      </div>
    </div>
  )

  if (bare) {
    return panel
  }

  return (
    <aside
      className="lm-right-card"
      aria-label="动态"
      aria-hidden={!open || undefined}
      data-open={open ? '' : undefined}
      data-over={overlay ? '' : undefined}
      inert={!open || undefined}
    >
      {panel}
    </aside>
  )
})

/** Follows one chat's status by itself; the panel is drawn again only when a row comes or goes. */
function DoingThere({ sessionId }: { sessionId: string }): React.JSX.Element {
  const words = useAppStore((state) => {
    const status = state.agentStatusByPaneKey.get(chatPaneKey(sessionId))
    return status?.state === 'working' ? doingElsewhere(status.toolName, status.toolInput) : '正在回复'
  })
  return <>{useHeldWords(words)}</>
}
