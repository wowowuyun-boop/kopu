// 改时间：反复的选「每天 / 周一到周五 / 每周几」加几点，一次的选哪天几点。
import { useState } from 'react'
import { DAYS, type LumaTimerTime } from '../backend/timers'
import { LumaChoice, LumaPick } from '../shell/LumaPick'

const pad = (value: number): string => String(value).padStart(2, '0')
/** As the box for a day and an hour writes it, on this computer's clock. */
export const localMinute = (at: number): string => {
  const d = new Date(at)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
const REPEATS = { daily: '每天', weekdays: '周一到周五', weekly: '每周' } as const
type Repeat = keyof typeof REPEATS

export function TimerTime({
  time,
  onSave,
  onCancel
}: {
  time: LumaTimerTime
  onSave: (time: LumaTimerTime) => Promise<boolean>
  onCancel: () => void
}): React.JSX.Element {
  const once = time.kind === 'once'
  const [repeat, setRepeat] = useState<Repeat>(once ? 'daily' : time.kind)
  const [day, setDay] = useState(time.kind === 'weekly' ? time.day : 1)
  const [typed, setTyped] = useState(once ? localMinute(time.at) : `${pad(time.hour)}:${pad(time.minute)}`)
  const [busy, setBusy] = useState(false)
  const at = once ? new Date(typed).getTime() : 0
  const past = once && typed !== '' && at <= Date.now()
  const next = (): LumaTimerTime => {
    if (once) {
      return { kind: 'once', at }
    }
    const [hour = 0, minute = 0] = typed.split(':').map(Number)
    return repeat === 'weekly' ? { kind: repeat, hour, minute, day } : { kind: repeat, hour, minute }
  }
  return (
    <form
      className="lm-timer-edit"
      aria-label="编辑时间"
      onSubmit={(event) => {
        event.preventDefault()
        setBusy(true)
        void onSave(next()).then((done) => (done ? onCancel() : setBusy(false)))
      }}
    >
      {once ? null : (
        <LumaPick name="频率" shown={REPEATS[repeat]} value={repeat} onPick={(value) => setRepeat(value === 'weekdays' || value === 'weekly' ? value : 'daily')}>
          {Object.entries(REPEATS).map(([value, words]) => (
            <LumaChoice key={value} value={value} words={words} />
          ))}
        </LumaPick>
      )}
      {!once && repeat === 'weekly' ? (
        <LumaPick name="星期" shown={DAYS[day]!} value={String(day)} onPick={(value) => setDay(Number(value))}>
          {DAYS.map((words, index) => (
            <LumaChoice key={words} value={String(index)} words={words} />
          ))}
        </LumaPick>
      ) : null}
      <input
        type={once ? 'datetime-local' : 'time'}
        className="lm-time"
        aria-label={once ? '执行时间' : '执行时间'}
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
      />
      <button type="submit" disabled={busy || typed === '' || past}>
        保存
      </button>
      <button type="button" onClick={onCancel}>
        取消
      </button>
      {past ? <p role="status">时间已过，请重新选择。</p> : null}
    </form>
  )
}
