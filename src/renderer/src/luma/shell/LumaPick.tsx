// 挑一个的菜单：模型、思考强度、按 Bot 看……都用它，不用系统自带的下拉。名字靠左，说明靠右、小一号、灰的。
import { useCallback, useContext, useEffect, useRef, useState } from 'react'
import * as DropdownMenu from 'radix-ui/dropdown-menu'
import { LumaIcon } from '../icons'
import { MenuContainer } from './LumaMenu'

export function LumaChoice({
  value,
  words,
  note,
  icon
}: {
  value: string
  words: string
  note?: string | undefined
  icon?: React.ReactNode
}): React.JSX.Element {
  // The one that holds now is in sight when a long list opens.
  const show = useCallback((item: HTMLDivElement | null) => {
    if (item?.dataset.state === 'checked') {
      item.scrollIntoView({ block: 'nearest' })
    }
  }, [])
  return (
    <DropdownMenu.RadioItem ref={show} value={value} textValue={words}>
      {icon}
      <span>{words}</span>
      {note ? <small>{note}</small> : null}
      <DropdownMenu.ItemIndicator asChild>
        <i className="lm-choice-on">
          <LumaIcon name="check" />
        </i>
      </DropdownMenu.ItemIndicator>
    </DropdownMenu.RadioItem>
  )
}

/** Only what is picked, beside words that name it. */
export function LumaPick({
  name,
  shown,
  icon = null,
  warning = null,
  value,
  onPick,
  disabled = false,
  children
}: {
  name: string
  /** What is picked, in words. */
  shown: string
  /** Left of it, for the eye only. */
  icon?: React.ReactNode
  /** Why what is picked can't be used now. */
  warning?: string | null
  value: string
  onPick: (value: string) => void
  disabled?: boolean
  children: React.ReactNode
}): React.JSX.Element {
  const container = useContext(MenuContainer)
  const prevShownRef = useRef(shown)
  const [swapSeq, setSwapSeq] = useState(0)
  useEffect(() => {
    if (prevShownRef.current !== shown) {
      prevShownRef.current = shown
      setSwapSeq((n) => n + 1)
    }
  }, [shown])

  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild disabled={disabled}>
        <button
          type="button"
          className="lm-picked"
          aria-label={`${name}：${shown}${warning ? `，${warning}` : ''}`}
        >
          {icon}
          <em data-value="">
            <span key={swapSeq} className={swapSeq > 0 ? 'lm-pick-val' : undefined}>
              {shown}
            </span>
            {warning ? <small>{warning}</small> : null}
          </em>
          <LumaIcon name="down" />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal container={container}>
        <DropdownMenu.Content
          className="lm-menu lm-choices"
          align="end"
          sideOffset={6}
          collisionPadding={12}
          aria-label={name}
        >
          <DropdownMenu.RadioGroup
            value={value}
            onValueChange={(next) => (next === value ? undefined : onPick(next))}
          >
            {children}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}
