// 卡片的外框：打开时是一张卡，点完收成一行。颜色、字号都在 cards.css。
import { useId } from 'react'

export function CardTick({ className = 'lm-card-tick' }: { className?: string }): React.JSX.Element {
  return (
    <svg className={className} viewBox="0 0 20 20" aria-hidden>
      <path d="M4.5 10.5l3.7 3.7 7.3-8" />
    </svg>
  )
}

const Chevron = (): React.JSX.Element => (
  <svg className="lm-card-chev" viewBox="0 0 16 16" aria-hidden>
    <path d="M6 3.5L10.5 8 6 12.5" />
  </svg>
)

export function Fold({ on, id, children }: { on: boolean; id?: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <div id={id} className="lm-fold" data-on={on ? '' : undefined} inert={!on}>
      <div>{children}</div>
    </div>
  )
}

export function CardLine({ line, good, onChange }: { line: string; good: boolean; onChange?: (() => void) | undefined }): React.JSX.Element {
  return (
    <div className="lm-card-line" role="status">
      {good ? <CardTick className="lm-card-ok" /> : null}
      <span>{line}</span>
      {onChange ? (
        <button type="button" onClick={onChange}>
          编辑
        </button>
      ) : null}
    </div>
  )
}

export function CardShell({
  tone,
  label,
  line,
  good = true,
  onChange,
  children
}: {
  /** `ask`: the software asks for a yes. `bad`: it could not be done. Neither is ever a Bot's to pick. */
  tone?: 'ask' | 'bad'
  label: string
  /** Set: it is folded into this line. */
  line: string | null
  good?: boolean
  onChange?: (() => void) | undefined
  children: React.ReactNode
}): React.JSX.Element {
  const folded = line !== null
  return (
    <div className="lm-card" data-tone={folded ? undefined : tone} data-folded={folded ? '' : undefined} role="group" aria-label={label}>
      <Fold on={!folded}>
        <div className="lm-card-in">{children}</div>
      </Fold>
      <Fold on={folded}>{folded ? <CardLine line={line} good={good} onChange={onChange} /> : null}</Fold>
    </div>
  )
}

/** 「查看详情」 and what is behind it. */
export function CardMore({ open, onOpen, children }: { open: boolean; onOpen: (open: boolean) => void; children: string }): React.JSX.Element {
  const id = useId()
  return (
    <>
      <button type="button" className="lm-card-more" aria-expanded={open} aria-controls={id} onClick={() => onOpen(!open)}>
        {open ? '收起详情' : '查看详情'}
        <Chevron />
      </button>
      <Fold on={open} id={id}>
        <div className="lm-card-detail">{children}</div>
      </Fold>
    </>
  )
}

export function CardOpens({ open, onOpen, head, children }: { open: boolean; onOpen: (open: boolean) => void; head: React.ReactNode; children: React.ReactNode }): React.JSX.Element {
  const id = useId()
  return (
    <div className="lm-card-acc">
      <button type="button" className="lm-card-row" aria-expanded={open} aria-controls={id} onClick={() => onOpen(!open)}>
        {head}
        <Chevron />
      </button>
      <Fold on={open} id={id}>
        {children}
      </Fold>
    </div>
  )
}

export function CardButton({ main, busy, disabled, onClick, children }: { main?: boolean; busy?: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode }): React.JSX.Element {
  return (
    <button type="button" className="lm-card-b" data-main={main ? '' : undefined} data-busy={busy ? '' : undefined} disabled={disabled || busy} onClick={onClick}>
      {children}
    </button>
  )
}
