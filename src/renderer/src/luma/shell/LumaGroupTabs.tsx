import { useEffect, useRef, useState } from 'react'
import { useDroppable } from '@dnd-kit/core'
import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { GROUP_NAME_CHARS, type LumaGroup } from '../../../../shared/luma/views'
import { LumaIcon } from '../icons'
import { changeGroups, openGroup } from '../state/groups'
import { LumaContextMenu, LumaMenuButton, type LumaMenuItem } from './LumaMenu'

/** What a dragged Bot is dropped on; 「全部」 takes it out of its group. */
export const TAB_AREA = 'tab:'

/** `bot`: the one that goes into the group once it has a name. */
export type GroupNaming = { kind: 'new'; bot?: string } | { kind: 'rename'; group: string }

/** A closing menu gives the focus back to its button first; the box takes it after that. */
const AFTER_MENU_MS = 40

function NameBox({
  start,
  label,
  onDone
}: {
  start: string
  label: string
  /** Null: nothing to save. False: the name was refused and can be changed. */
  onDone: (name: string | null) => Promise<boolean>
}): React.JSX.Element {
  const [name, setName] = useState(start)
  const box = useRef<HTMLInputElement>(null)
  const taken = useRef(false)
  const busy = useRef(false)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      box.current?.focus()
      box.current?.select()
      box.current?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
      taken.current = true
    }, AFTER_MENU_MS)
    return () => window.clearTimeout(timer)
  }, [])
  const finish = async (words: string): Promise<void> => {
    if (busy.current) {
      return
    }
    busy.current = true
    const kept = await onDone(words.trim() && words.trim() !== start ? words.trim() : null)
    if (!kept) {
      busy.current = false
      box.current?.focus()
    }
  }
  return (
    <input
      ref={box}
      className="lm-tab-name"
      value={name}
      size={Math.max(4, name.length * 2)}
      maxLength={GROUP_NAME_CHARS}
      aria-label={label}
      placeholder="组名"
      autoComplete="off"
      onChange={(event) => setName(event.target.value)}
      onBlur={() => (taken.current ? void finish(name) : undefined)}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) {
          return
        }
        if (event.key === 'Enter') {
          event.preventDefault()
          void finish(name)
        } else if (event.key === 'Escape') {
          event.preventDefault()
          void finish('')
        }
      }}
    />
  )
}

function Tab({
  group,
  on,
  fresh,
  menu
}: {
  /** Null: 「全部」, which has no menu. */
  group: LumaGroup | null
  on: boolean
  fresh: boolean
  menu: readonly LumaMenuItem[]
}): React.JSX.Element {
  const { isOver, setNodeRef } = useDroppable({ id: `${TAB_AREA}${group?.id ?? ''}` })
  const spot = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (on) {
      spot.current?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
    }
  }, [on])
  const name = group?.name ?? '全部'
  const button = (
    <button
      type="button"
      aria-pressed={on}
      aria-label={fresh ? `${name}，有新消息` : undefined}
      onClick={() => openGroup(group?.id ?? null)}
    >
      {name}
      {fresh ? <i /> : null}
    </button>
  )
  return (
    <div
      ref={(node) => {
        setNodeRef(node)
        spot.current = node
      }}
      className="lm-tab"
      data-on={on ? '' : undefined}
      data-over={isOver ? '' : undefined}
    >
      {group ? <LumaContextMenu items={menu}>{button}</LumaContextMenu> : button}
      {group && on ? <LumaMenuButton label={`${name}：更多`} className="lm-tab-more" items={menu} align="start" /> : null}
    </div>
  )
}

export function LumaGroupTabs({
  groups,
  open,
  fresh,
  naming,
  onName
}: {
  groups: readonly LumaGroup[]
  open: string | null
  /** Groups, `null` for 「全部」, where somebody said something new. */
  fresh: ReadonlySet<string | null>
  naming: GroupNaming | null
  onName: (naming: GroupNaming | null) => void
}): React.JSX.Element {
  const confirm = useConfirmationDialog()
  const remove = async ({ id, name, bots }: LumaGroup): Promise<void> => {
    const sure =
      bots.length === 0 ||
      (await confirm({
        title: `删除「${name}」分组？`,
        description: '仅删除分组。Bot 和对话保留在「全部」中。',
        confirmLabel: '删除分组',
        confirmVariant: 'destructive'
      }))
    if (sure) {
      await changeGroups({ do: 'remove', group: id })
    }
  }
  const menuOf = (group: LumaGroup, at: number): LumaMenuItem[] => [
    { label: '重命名', icon: 'pen', onPick: () => onName({ kind: 'rename', group: group.id }) },
    {
      label: '前移',
      icon: 'left',
      disabled: at === 0,
      onPick: () => void changeGroups({ do: 'move', group: group.id, to: at - 1 })
    },
    {
      label: '后移',
      icon: 'forward',
      disabled: at === groups.length - 1,
      onPick: () => void changeGroups({ do: 'move', group: group.id, to: at + 1 })
    },
    'line',
    { label: '删除分组', icon: 'bin', danger: true, onPick: () => void remove(group) }
  ]
  const named = async (change: Parameters<typeof changeGroups>[0] | null): Promise<boolean> => {
    const done = change === null || (await changeGroups(change))
    if (done) {
      onName(null)
    }
    return done
  }
  return (
    <div className="lm-tabs" role="group" aria-label="分组">
      <div
        className="lm-tabs-scroll"
        onWheel={(event) => {
          if (event.deltaX === 0) {
            event.currentTarget.scrollLeft += event.deltaY
          }
        }}
      >
        <Tab group={null} on={open === null} fresh={open !== null && fresh.has(null)} menu={[]} />
        {groups.map((group, at) =>
          naming?.kind === 'rename' && naming.group === group.id ? (
            <NameBox
              key={group.id}
              start={group.name}
              label={`重命名「${group.name}」`}
              onDone={(name) => named(name ? { do: 'rename', group: group.id, name } : null)}
            />
          ) : (
            <Tab
              key={group.id}
              group={group}
              on={open === group.id}
              fresh={open !== group.id && fresh.has(group.id)}
              menu={menuOf(group, at)}
            />
          )
        )}
        {naming?.kind === 'new' ? (
          <NameBox
            start=""
            label="分组名称"
            onDone={(name) => named(name ? { do: 'add', name, ...(naming.bot ? { bot: naming.bot } : {}) } : null)}
          />
        ) : null}
      </div>
      {naming?.kind === 'new' ? null : (
        <button
          type="button"
          className="lm-tab-add"
          aria-label="新建分组"
          title="新建分组"
          onClick={() => onName({ kind: 'new' })}
        >
          <LumaIcon name="plus" />
        </button>
      )}
    </div>
  )
}
