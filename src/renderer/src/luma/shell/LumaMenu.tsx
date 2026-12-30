import { createContext, useContext } from 'react'
import * as ContextMenu from 'radix-ui/context-menu'
import * as DropdownMenu from 'radix-ui/dropdown-menu'
import { LumaIcon, type LumaIconName } from '../icons'

export const MenuContainer = createContext<HTMLElement | null>(null)
export type LumaMenuItem =
  | {
      label: string
      icon?: LumaIconName
      face?: React.ReactNode
      note?: string
      onPick: () => void
      danger?: boolean
      disabled?: boolean
      /** One of several, and the one that holds now. */
      on?: boolean
      /** Something new waits there. */
      fresh?: boolean
    }
  | { label: string; icon?: LumaIconName; items: readonly LumaMenuItem[] }
  | { head: string }
  | 'line'

/** The parts both kinds of menu share. */
type Kit = Pick<typeof DropdownMenu, 'Item' | 'Portal' | 'Sub' | 'SubTrigger' | 'SubContent'>

function Items({ items, kit }: { items: readonly LumaMenuItem[]; kit: Kit }): React.ReactNode {
  return items.map((item, index) =>
    item === 'line' ? (
      <hr key={index} />
    ) : 'head' in item ? (
      <p key={index}>{item.head}</p>
    ) : 'items' in item ? (
      <kit.Sub key={item.label}>
        <kit.SubTrigger>
          {item.icon ? <LumaIcon name={item.icon} /> : null}
          <span>{item.label}</span>
          <LumaIcon name="right" />
        </kit.SubTrigger>
        <kit.Portal>
          <kit.SubContent className="lm-menu" sideOffset={4} collisionPadding={12}>
            <Items items={item.items} kit={kit} />
          </kit.SubContent>
        </kit.Portal>
      </kit.Sub>
    ) : (
      <kit.Item
        key={`${item.label}-${index}`}
        disabled={item.disabled}
        data-danger={item.danger ? '' : undefined}
        aria-current={item.on ? 'true' : undefined}
        onSelect={item.onPick}
      >
        {item.icon ? <LumaIcon name={item.icon} /> : null}
        {item.face}
        <span>{item.label}</span>
        {item.note ? <small>{item.note}</small> : null}
        {item.fresh ? <i role="img" aria-label="有新消息" /> : null}
        {item.on ? <LumaIcon name="check" /> : null}
      </kit.Item>
    )
  )
}

/** A right-click menu; the keyboard's menu key opens it too. */
export function LumaContextMenu({
  items,
  children
}: {
  items: readonly LumaMenuItem[]
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <ContextMenu.Root modal={false}>
      <ContextMenu.Trigger asChild>{children}</ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content className="lm-menu" collisionPadding={12}>
          <Items items={items} kit={ContextMenu} />
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  )
}

/** The quiet 「⋯」 beside something, for what it can do besides opening. */
export function LumaMenuButton({
  label,
  items,
  tip,
  align = 'end',
  className = 'lm-tool',
  children
}: {
  label: string
  items: readonly LumaMenuItem[]
  tip?: string
  align?: 'start' | 'end'
  className?: string
  children?: React.ReactNode
}): React.JSX.Element {
  const container = useContext(MenuContainer)
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <button type="button" className={className} aria-label={label} title={tip ?? label}>
          {children ?? <LumaIcon name="dots" />}
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal container={container}>
        <DropdownMenu.Content
          className="lm-menu"
          align={align}
          sideOffset={6}
          collisionPadding={12}
        >
          <Items items={items} kit={DropdownMenu} />
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}
