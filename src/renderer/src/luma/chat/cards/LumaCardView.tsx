// Bot 在回答里拼的卡片。字全是普通文字；能按的只有真有动作的几种，颜色由不得它。
import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { CardButton as Button, CardItem, CardMetric, CardPart, LumaCard } from '../../../../../shared/luma/cards/card-format'
import { pickedSentence } from '../../../../../shared/luma/cards/decided-words'
import type { LumaCardMark } from '../../../../../shared/luma/views'
import { lumaFilePath } from '../LumaFileCard'
import { lumaFileRuns } from '../../open/file-kinds'
import { fileThere, openLumaFile, openLumaWeb } from '../../open/open-actions'
import { useLumaPlace } from '../../open/place-context'
import { LumaCardsContext } from './cards-context'
import { CardChoices } from './CardChoices'
import { keepsOpen, nameAndNumber, shareOf } from './card-rules'
import { CardButton, CardLine, CardMore, CardOpens, CardShell, CardTick } from './CardShell'

const BLANK: LumaCardMark = { rev: 0, picked: null, ticks: {} }
type Press = { said: string; ids: string[]; good: boolean }
const NOT_NOW = '先不用'

function Bar({ share }: { share: number }): React.JSX.Element {
  return (
    <div className="lm-card-bar" aria-hidden>
      <i style={{ transform: `scaleX(${share})` }} />
    </div>
  )
}

function Metric({ items }: { items: readonly CardMetric[] }): React.JSX.Element {
  const [only] = items
  if (items.length === 1 && only) {
    const share = shareOf(only.note)
    return (
      <div>
        <div className="lm-card-big">
          {only.value}
          {only.unit ? <small>{only.unit}</small> : null}
        </div>
        <small>{[only.label, only.note].filter(Boolean).join('，')}</small>
        {share === null ? null : <Bar share={share} />}
      </div>
    )
  }
  return (
    <div className="lm-card-tiles" data-numbers={items.some(({ value, unit }) => value.length + unit.length > 6) ? 'long' : ''}>
      {items.map(({ label, value, unit, note }, at) => (
        <div key={at} className="lm-card-box">
          <small>{label}</small>
          <div className="lm-card-big">
            {value}
            {unit ? <small>{unit}</small> : null}
          </div>
          {note ? <small>{note}</small> : null}
        </div>
      ))}
    </div>
  )
}

function Point({ item }: { item: CardItem }): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const head = (
    <>
      <span className="lm-card-grow">
        {item.title}
        {item.note ? <small>{item.note}</small> : null}
      </span>
      {item.trailing ? <span className="lm-card-num">{item.trailing}</span> : null}
    </>
  )
  return item.lines.length > 0 ? (
    <CardOpens open={open} onOpen={setOpen} head={head}>
      <div className="lm-card-sub">
        {item.lines.map((line, at) => {
          const [name, number] = nameAndNumber(line)
          return (
            <div key={at}>
              <span>{name}</span>
              <span>{number}</span>
            </div>
          )
        })}
      </div>
    </CardOpens>
  ) : (
    <div className="lm-card-row">{head}</div>
  )
}

function Row({ part }: { part: Extract<CardPart, { is: 'row' }> }): React.JSX.Element {
  const [open, setOpen] = useState(false)
  return (
    <div className="lm-card-box">
      <div className="lm-card-row">
        <span className="lm-card-grow">
          {part.label}
          {part.note ? <small>{part.note}</small> : null}
          {part.detail ? (
            <CardMore open={open} onOpen={setOpen}>
              {part.detail}
            </CardMore>
          ) : null}
        </span>
        {part.value ? <span className="lm-card-num">{part.value}</span> : null}
      </div>
    </div>
  )
}

function Checks({ part, isOn, onTick }: { part: Extract<CardPart, { is: 'checks' }>; isOn: (item: string) => boolean; onTick: ((item: string, on: boolean) => void) | null }): React.JSX.Element {
  return (
    <div className="lm-card-box lm-card-todo" data-lines="">
      {part.items.map(({ id, title, note, trailing, lines }) => {
        const said = note || lines.join('，')
        return (
          <button key={id} type="button" className="lm-card-row" role="checkbox" aria-checked={isOn(id)} disabled={!onTick} onClick={() => onTick?.(id, !isOn(id))}>
            <span className="lm-card-square">
              <CardTick />
            </span>
            <span className="lm-card-grow">
              <span className="lm-card-name">{title}</span>
              {said ? <small>{said}</small> : null}
            </span>
            {trailing ? <span className="lm-card-num">{trailing}</span> : null}
          </button>
        )
      })}
    </div>
  )
}

/** Files that are there now, by path as written; programs are never opened from a card. */
function useFilesThere(buttons: readonly Button[], folder: string | null): ReadonlyMap<string, string> {
  const [there, setThere] = useState<ReadonlyMap<string, string>>(new Map())
  const wanted = buttons.flatMap((button) => (button.does === 'file' ? [button.target] : [])).join('\n')
  useEffect(() => {
    let gone = false
    const found = wanted.split('\n').flatMap((target): [string, string][] => {
      const path = target ? lumaFilePath(target, folder) : null
      return path && !lumaFileRuns(path) ? [[target, path]] : []
    })
    void Promise.all(found.map(async (pair) => ((await fileThere(pair[1])) ? [pair] : []))).then((seen) => {
      if (!gone) {
        setThere(new Map(seen.flat()))
      }
    })
    return () => {
      gone = true
    }
  }, [wanted, folder])
  return there
}

export function LumaCardView({ card, id, folder }: { card: LumaCard; id: string; folder: string | null }): React.JSX.Element {
  const place = useLumaPlace()
  const chat = useContext(LumaCardsContext)
  const ready = chat?.marks !== null && chat !== null
  const mark = chat?.marks?.cards[id] ?? BLANK
  const { picked, rev } = mark
  const choices = card.parts.find((part) => part.is === 'choices')
  const [again, setAgain] = useState(false)
  const [on, setOn] = useState<readonly string[] | null>(null)
  const [busy, setBusy] = useState(false)
  const pressed = useRef(false)
  const [ticks, setTicks] = useState<Readonly<Record<string, boolean>>>({})
  const there = useFilesThere(card.buttons, folder)
  const chosen = on ?? (picked?.ids.length ? picked.ids : (choices?.on ?? []))
  const titleOf = (ids: readonly string[]): string => (choices?.items ?? []).filter((item) => ids.includes(item.id)).map(({ title }) => title).join('、')
  const open = keepsOpen(card)
  const done = picked !== null && !again
  const before = picked?.before ?? null
  const line = !picked
    ? null
    : before && before.said !== picked.said
      ? `已更改为：${picked.said}（${picked.late ? `原选择「${before.said}」已执行` : `原选择：${before.said}`}）`
      : picked.said === NOT_NOW ? '已跳过' : `已选择：${picked.said}`

  const press = async ({ said, ids }: Omit<Press, 'good'>): Promise<void> => {
    if (!chat || !ready || pressed.current) {
      return
    }
    if (again && picked?.said === said) {
      setAgain(false)
      return
    }
    pressed.current = true
    setBusy(true)
    const was = again && picked ? picked.said : undefined
    const words = pickedSentence(card.title, said, was)
    const late = was !== undefined && picked !== null && chat.begun(picked.words)
    await chat.pick(id, rev, { said, words, ids, at: Date.now(), late })
    pressed.current = false
    setBusy(false)
    setAgain(false)
    setOn(null)
  }
  const checks = useMemo(
    () => card.parts.flatMap((part, at) => (part.is === 'checks' ? part.items.map((item) => ({ key: `${at}/${item.id}`, on: part.on.includes(item.id) })) : [])),
    [card]
  )
  const isTicked = (key: string, first: boolean): boolean => ticks[key] ?? mark.ticks[key] ?? first
  const ticked = checks.filter((item) => isTicked(item.key, item.on)).length
  const tick = (key: string, next: boolean): void => {
    setTicks((had) => ({ ...had, [key]: next }))
    chat?.tick(id, key, next).catch(() => setTicks(({ [key]: _lost, ...rest }) => rest))
  }
  const says = card.buttons.filter(({ does }) => does === 'say')
  const opens = card.buttons.flatMap((button) => (button.does === 'web' || (button.does === 'file' && there.has(button.target)) ? [button] : []))
  const reopen = ready ? (): void => setAgain(true) : undefined
  const warn = again && picked && chat?.begun(picked.words) ? `已按「${picked.said}」执行。更改后将按新选择继续，已执行的操作不会自动撤销。` : null
  const askable = (choices !== undefined || says.length > 0) && !(open && done)

  return (
    <CardShell label={card.title} line={open || !done ? null : line} good={picked?.said !== NOT_NOW} onChange={reopen}>
      <div className="lm-card-head">
        <b>{card.title}</b>
        {checks.length > 0 ? (
          <small aria-live="polite">{ticked === checks.length ? '已完成' : `${ticked} / ${checks.length}`}</small>
        ) : card.status ? (
          <small>{card.status}</small>
        ) : null}
      </div>
      {card.subtitle ? <small>{card.subtitle}</small> : null}
      {checks.length > 0 ? <Bar share={ticked / checks.length} /> : null}
      {card.parts.map((part, at) =>
        part.is === 'metric' ? (
          <Metric key={at} items={part.items} />
        ) : part.is === 'row' ? (
          <Row key={at} part={part} />
        ) : part.is === 'tiles' ? (
          <div key={at} className="lm-card-tiles">
            {part.items.map((item) => (
              <div key={item.id} className="lm-card-box">
                <small>{item.title}</small>
                {[...item.lines, item.note, item.trailing].filter(Boolean).map((said, index) => (
                  <div key={index}>{said}</div>
                ))}
              </div>
            ))}
          </div>
        ) : part.is === 'points' ? (
          <div key={at} className="lm-card-box" data-lines="">
            {part.items.map((item) => (
              <Point key={item.id} item={item} />
            ))}
          </div>
        ) : part.is === 'checks' ? (
          <Checks
            key={at}
            part={part}
            isOn={(item) => isTicked(`${at}/${item}`, part.on.includes(item))}
            onTick={ready ? (item, next) => tick(`${at}/${item}`, next) : null}
          />
        ) : (
          <CardChoices key={at} label={card.title} items={part.items} many={part.many} on={chosen} onPick={setOn} />
        )
      )}
      {warn ? <p className="lm-card-warn">{warn}</p> : null}
      {opens.length > 0 || askable ? (
        <div className="lm-card-btns">
          {askable && choices ? (
            <>
              <CardButton main busy={busy} disabled={!ready || chosen.length === 0} onClick={() => void press({ said: titleOf(chosen), ids: [...chosen] })}>
                确定
              </CardButton>
              <CardButton disabled={!ready || busy} onClick={() => (again ? setAgain(false) : void press({ said: NOT_NOW, ids: [] }))}>
                {again ? '取消' : '暂不处理'}
              </CardButton>
            </>
          ) : null}
          {askable && !choices
            ? says.map(({ label, main }, at) => (
                <CardButton key={`say${at}`} main={main} disabled={!ready || busy} onClick={() => void press({ said: label, ids: [] })}>
                  {label}
                </CardButton>
              ))
            : null}
          {askable && !choices && again ? <CardButton onClick={() => setAgain(false)}>取消</CardButton> : null}
          {opens.map(({ label, main, does, target }, at) => (
            <CardButton
              key={`open${at}`}
              main={main}
              onClick={() => (does === 'web' ? openLumaWeb(place, target) : openLumaFile(place, there.get(target)!))}
            >
              <span title={does === 'web' ? target : there.get(target)}>{label}</span>
            </CardButton>
          ))}
        </div>
      ) : null}
      {open && done && line ? <CardLine line={line} good={picked?.said !== NOT_NOW} onChange={reopen} /> : null}
    </CardShell>
  )
}
