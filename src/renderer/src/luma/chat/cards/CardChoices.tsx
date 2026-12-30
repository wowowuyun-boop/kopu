import { useLayoutEffect, useRef } from 'react'
import type { CardItem } from '../../../../../shared/luma/cards/card-format'
import { CardTick } from './CardShell'

/** Pick one: the plate slides to it. Pick several: each has its own tick. */
export function CardChoices({
  label,
  items,
  many,
  on,
  onPick
}: {
  label: string
  items: readonly CardItem[]
  many: boolean
  on: readonly string[]
  onPick: (ids: string[]) => void
}): React.JSX.Element {
  const box = useRef<HTMLDivElement>(null)
  const plate = useRef<HTMLElement>(null)
  const at = many ? -1 : items.findIndex(({ id }) => id === on[0])
  useLayoutEffect(() => {
    const [list, thumb] = [box.current, plate.current]
    if (!list || !thumb) {
      return
    }
    const place = (): void => {
      const row = list.querySelectorAll<HTMLElement>('[role=radio]')[at]
      if (row) {
        thumb.style.height = `${row.offsetHeight - 8}px`
        thumb.style.transform = `translateY(${row.offsetTop + 4}px)`
      }
    }
    place()
    const watch = new ResizeObserver(place)
    watch.observe(list)
    return () => watch.disconnect()
  }, [at])
  const onKeyDown = (event: React.KeyboardEvent, from: number): void => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key]
    if (step) {
      event.preventDefault()
      const to = (from + step + items.length) % items.length
      const rows = box.current?.querySelectorAll<HTMLElement>('.lm-card-row')
      rows?.[to]?.focus()
      if (!many) {
        onPick([items[to]!.id])
      }
    }
  }
  return (
    <div ref={box} className="lm-card-box lm-card-pick" role={many ? 'group' : 'radiogroup'} aria-label={label}>
      {many ? null : <i ref={plate} className="lm-card-thumb" />}
      {items.map(({ id, title, note, lines, trailing }, index) => {
        const picked = on.includes(id)
        const said = note || lines.join('，')
        return (
          <button
            key={id}
            type="button"
            className="lm-card-row"
            role={many ? 'checkbox' : 'radio'}
            aria-checked={picked}
            tabIndex={many || picked ? 0 : -1}
            onClick={() => onPick(many ? (picked ? on.filter((other) => other !== id) : [...on, id]) : [id])}
            onKeyDown={(event) => onKeyDown(event, index)}
          >
            <span className="lm-card-grow">
              {title}
              {said ? <small>{said}</small> : null}
            </span>
            {trailing ? <span className="lm-card-num">{trailing}</span> : null}
            <CardTick />
          </button>
        )
      })}
    </div>
  )
}
