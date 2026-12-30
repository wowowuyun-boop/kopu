import { useState } from 'react'
import { toast } from 'sonner'
import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { FAILS_TO_STOP } from '../../../../shared/luma/timer-words'
import { timeUpdates, useLumaTimers, type LumaTimer } from '../backend/timers'
import { LumaAvatar } from '../bots/LumaAvatar'
import { LumaIcon } from '../icons'
import { LumaMenuButton } from '../shell/LumaMenu'
import { showLumaPage, useLumaView } from '../state/view'
import { LumaPageFrame, type LumaPageProps } from './LumaPageFrame'
import { TimerTime } from './TimerTime'

export function TimersPage({ bots }: LumaPageProps): React.JSX.Element {
  const confirm = useConfirmationDialog()
  const { timers: all, failed, act } = useLumaTimers()
  const { page } = useLumaView()
  const [editing, setEditing] = useState<string | null>(null)
  const only = page.kind === 'timers' ? bots.find(({ id }) => id === page.bot) : undefined
  const timers = only && all ? all.filter(({ botId }) => botId === only.id) : all
  const remove = async (timer: LumaTimer): Promise<void> => {
    const sure = await confirm({
      title: `删除「${timer.name}」？`,
      description: '删除后不再执行。已有结果会保留在对话中。',
      confirmLabel: '删除',
      confirmVariant: 'destructive'
    })
    if (sure) {
      await act('automation.delete', { id: timer.id })
    }
  }
  return (
    <LumaPageFrame title="定时任务">
      {only ? (
        <button type="button" className="lm-only" title="查看全部" onClick={() => showLumaPage({ kind: 'timers' })}>
          <LumaAvatar bot={only} size={20} still />
          仅显示{only.name}的
          <LumaIcon name="close" />
        </button>
      ) : null}
      <h3>定时任务</h3>
      {timers === null ? (
        <p role="status">{failed ? '加载失败，稍后自动重试。' : '正在加载…'}</p>
      ) : timers.length === 0 ? (
        <p>{only ? `${only.name}暂无定时任务。向该 Bot` : '暂无定时任务。向任意 Bot '}发送「每周五下午 4 点整理本周进展」即可创建。</p>
      ) : (
        <div className="lm-set-rows">
          {timers.map((timer) => {
            const bot = bots.find(({ id }) => id === timer.botId)
            const switchTo = (): void => {
              if (!timer.on && timer.time.kind === 'once' && timer.time.at <= Date.now()) {
                toast('执行时间已过，请重新设置。')
                setEditing(timer.id)
                return
              }
              void act('automation.update', { id: timer.id, updates: { enabled: !timer.on } })
            }
            return (
              <div key={timer.id} className="lm-timer">
                <div className="lm-set-row">
                  {bot ? <LumaAvatar bot={bot} size={36} /> : null}
                  <span>
                    <b>{timer.name}</b>
                    <small>
                      {[bot?.name, timer.when, timer.on ? (timer.next ? `下次 ${timer.next}` : null) : timer.stopped ? null : '已停止']
                        .filter(Boolean)
                        .join('，')}
                    </small>
                    {timer.stopped ? (
                      <small data-bad="">连续 {FAILS_TO_STOP} 次执行失败（{timer.stopped}），已停止。请解决问题后重新启用</small>
                    ) : timer.last ? (
                      <small data-bad={timer.failed ? '' : undefined}>{timer.last}</small>
                    ) : null}
                  </span>
                  <button
                    type="button"
                    className="lm-switch-button"
                    role="switch"
                    aria-checked={timer.on}
                    aria-label={timer.name}
                    title={timer.on ? '暂停' : '启用'}
                    onClick={switchTo}
                  >
                    <span className="lm-switch" />
                  </button>
                  <LumaMenuButton
                    label={`${timer.name}：更多`}
                    items={[
                      {
                        label: timer.going ? '正在处理' : '立即执行',
                        icon: 'play',
                        disabled: timer.going,
                        onPick: () =>
                          void act('automation.runNow', { id: timer.id }).then(
                            (done) => done && toast.success('任务已启动，结果将发送至对话')
                          )
                      },
                      { label: '编辑时间', icon: 'clock', onPick: () => setEditing(timer.id) },
                      'line',
                      { label: '删除', icon: 'bin', danger: true, onPick: () => void remove(timer) }
                    ]}
                  />
                </div>
                {editing === timer.id ? (
                  <TimerTime
                    time={timer.time}
                    onCancel={() => setEditing(null)}
                    onSave={(time) => act('automation.update', { id: timer.id, updates: { ...timeUpdates(time), enabled: true } })}
                  />
                ) : null}
              </div>
            )
          })}
        </div>
      )}
      {timers?.length ? <p>关闭窗口后，Kopu 仍在系统托盘运行。因关机或睡眠错过的任务，下次启动时补执行一次。</p> : null}
    </LumaPageFrame>
  )
}
