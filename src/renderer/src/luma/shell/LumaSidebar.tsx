import { LumaUpdate } from '../settings/LumaUpdate'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type Modifier
} from '@dnd-kit/core'
import * as DropdownMenu from 'radix-ui/dropdown-menu'
import { botRefKey, isSameBot } from '@/lib/bot-hosts'
import type { Bot } from '../../../../shared/bot-types'
import { openLumaBot, startLumaChat } from '../bots/bot-actions'
import type { LumaBotLine } from '../bots/bot-lines'
import { LumaAvatar } from '../bots/LumaAvatar'
import { cubMood } from '../cub/use-faces'
import { LumaIcon } from '../icons'
import { groupOf, openGroup, placeInGroup, useLumaGroups } from '../state/groups'
import { calm } from '../state/look'
import { lumaPinKey, pinLuma, unpinLuma, useLumaPins } from '../state/pins'
import { useTalking } from '../state/talking'
import { isLumaRail, openNewBotModal, setLumaFinding, useLumaView } from '../state/view'
import { arrangeLumaBots, listTime, listUnpinnedBots, type LumaPinned } from './luma-list'
import { LumaGroupTabs, TAB_AREA, type GroupNaming } from './LumaGroupTabs'
import { LumaContextMenu, LumaMenuButton, type LumaMenuItem } from './LumaMenu'
import { LumaNavButton } from './LumaNav'
import { pinOf, useBotMenu } from './use-bot-menu'

/** Three rows at most, fewer in a low window; the rest fold away so the list below stays in sight. */
const PINS_A_ROW = 4
const PIN_AREA = 'pins'
const LIST_AREA = 'list'
/** A Bot is in the list and may be pinned too, so its row is dragged under a name of its own. */
const ROW = 'row|'

const DRAGGED_SIZE = 50

/** Keeps the dragged picture under the pointer, wherever the wide row was picked up. */
const underPointer: Modifier = ({ activatorEvent, draggingNodeRect, transform }) =>
  activatorEvent instanceof PointerEvent && draggingNodeRect
    ? {
        ...transform,
        x: transform.x + activatorEvent.clientX - draggingNodeRect.left - DRAGGED_SIZE / 2,
        y: transform.y + activatorEvent.clientY - draggingNodeRect.top - DRAGGED_SIZE / 2
      }
    : transform

const SPOKEN = {
  announcements: {
    onDragStart: () => '已开始拖动。拖至顶部置顶，拖至标签更改分组。',
    onDragOver: () => undefined,
    onDragEnd: () => '已放置。',
    onDragCancel: () => '未移动。'
  },
  screenReaderInstructions: { draggable: '支持拖动。按菜单键可置顶、排序或更改分组。' }
}

type Mark = { kind: 'ask' } | { kind: 'new'; count: number } | null

const markWords = (mark: NonNullable<Mark>): string =>
  mark.kind === 'ask' ? '待确认' : `${mark.count} 条未读`

/** Upon a picture there is only room to say that something is there. */
function Dot({ mark }: { mark: Mark }): React.JSX.Element | null {
  return mark ? (
    <i className="lm-dot" data-ask={mark.kind === 'ask' ? '' : undefined} role="img" aria-label={markWords(mark)} />
  ) : null
}

type BotProps = {
  bot: Bot
  line: LumaBotLine | undefined
  current: boolean
  mark: Mark
  menu: readonly LumaMenuItem[]
}

function PinTile({
  entry,
  line,
  current,
  mark,
  menu,
  faces
}: Omit<BotProps, 'bot'> & { entry: LumaPinned; faces: boolean }): React.JSX.Element {
  const mood = cubMood(line?.working === true, line?.waiting === true, useTalking(entry.bot.id))
  const drag = useDraggable({ id: entry.key, data: { bot: entry.bot } })
  const drop = useDroppable({ id: `pin:${entry.key}` })
  return (
    <LumaContextMenu items={menu}>
      <button
        type="button"
        ref={(node) => {
          drag.setNodeRef(node)
          drop.setNodeRef(node)
        }}
        {...drag.listeners}
        className={`lm-pin${drag.isDragging ? ' lm-dragging' : ''}${drop.isOver ? ' lm-drop-pins' : ''}`}
        aria-current={current ? 'true' : undefined}
        title={entry.bot.name}
        onClick={() => openLumaBot(entry.bot)}
      >
        <LumaAvatar bot={entry.bot} size={50} mood={mood} follow />
        <span>{entry.bot.name}</span>
        {mark?.kind === 'new' && !faces ? (
          <em className="lm-pin-count" role="img" aria-label={markWords(mark)}>
            {mark.count > 99 ? '99+' : mark.count}
          </em>
        ) : (
          <Dot mark={mark} />
        )}
      </button>
    </LumaContextMenu>
  )
}

function BotRow({ bot, line, current, mark, menu, faces }: BotProps & { faces: boolean }): React.JSX.Element {
  const mood = cubMood(line?.working === true, line?.waiting === true, useTalking(bot.id))
  const drag = useDraggable({ id: `${ROW}${lumaPinKey(pinOf(bot))}`, data: { bot } })
  return (
    <div className="lm-row-box" data-on={current ? '' : undefined}>
      <LumaContextMenu items={menu}>
        <button
          type="button"
          ref={drag.setNodeRef}
          {...drag.listeners}
          className={`lm-row${drag.isDragging ? ' lm-dragging' : ''}`}
          aria-current={current ? 'true' : undefined}
          title={bot.name}
          onClick={() => openLumaBot(bot)}
        >
          <LumaAvatar bot={bot} size={42} mood={mood} follow />
          <span>
            <b>
              <span>{bot.name}</span>
              {line && line.at > 0 ? <time dateTime={new Date(line.at).toISOString()}>{listTime(line.at)}</time> : null}
            </b>
            <small>
              <span>
                {line?.waiting
                  ? '待确认'
                  : line?.working
                    ? '正在处理'
                    : (line?.text ?? (line ? (line.talked ? '新对话' : '暂无对话') : '\u00a0'))}
              </span>
              {mark?.kind === 'new' ? (
                <em role="img" aria-label={markWords(mark)}>
                  {mark.count > 99 ? '99+' : mark.count}
                </em>
              ) : null}
            </small>
          </span>
          {/* The number has no room beside a picture alone, so there it is a dot. */}
          {mark && (mark.kind === 'ask' || faces) ? <Dot mark={mark} /> : null}
        </button>
      </LumaContextMenu>
      <LumaMenuButton label={`${bot.name}：更多`} items={menu} />
    </div>
  )
}

type SelBox = { x: number; y: number; w: number; h: number; slide: boolean }

/**
 * Tracks the currently selected item inside a sidebar container (.lm-pin-grid or .lm-rows)
 * and renders a sliding grey highlight driven strictly by --bot-switch-time / --bot-switch-ease.
 * Re-measures the target row after every render so reordering (new message, loaded time, pin order,
 * group switch, search restore) follows the active row immediately without sliding, while switching
 * to another Bot slides smoothly. Skips state updates when geometry is unchanged.
 */
export function useSidebarSelectionSlider(
  containerRef: React.RefObject<HTMLElement | null>,
  selector: string,
  activeId: string | null
): SelBox | null {
  const [box, setBox] = useState<SelBox | null>(null)
  const shown = useRef<SelBox | null>(null)
  const prevActiveRef = useRef<string | null>(null)
  // Set only when it moved. Setting the same again after every render is not always free: while a slower update waits,
  // React renders for it, which sets it again, until it gives up ("maximum update depth") and the whole window is gone.
  const place = useCallback((target: HTMLElement | null, slide: boolean): void => {
    const now = shown.current
    const next = target && {
      x: target.offsetLeft,
      y: target.offsetTop,
      w: target.offsetWidth,
      h: target.offsetHeight,
      slide
    }
    if (now === next || (now && next && now.x === next.x && now.y === next.y && now.w === next.w && now.h === next.h)) {
      return
    }
    shown.current = next
    setBox(next)
  }, [])

  useLayoutEffect(() => {
    const target = activeId ? (containerRef.current?.querySelector<HTMLElement>(selector) ?? null) : null
    const before = prevActiveRef.current
    prevActiveRef.current = target ? activeId : null
    place(target, before !== null && before !== activeId && !calm())
  })

  // Snap cleanly on container resize without wobbling.
  useEffect(() => {
    const container = containerRef.current
    if (!container || typeof ResizeObserver === 'undefined') {
      return
    }
    const observer = new ResizeObserver(() => {
      const target = container.querySelector<HTMLElement>(selector)
      if (target && shown.current) {
        place(target, false)
      }
    })
    observer.observe(container)
    return () => observer.disconnect()
  }, [containerRef, selector, place])

  return box
}

function SelectionBg({ box }: { box: SelBox | null }): React.JSX.Element | null {
  if (!box) {
    return null
  }
  return (
    <span
      className="lm-bot-sel-bg"
      aria-hidden
      data-slide={box.slide ? '' : undefined}
      style={{
        width: `${box.w}px`,
        height: `${box.h}px`,
        transform: `translate3d(${box.x}px, ${box.y}px, 0)`
      }}
    />
  )
}

export function LumaSidebar({
  bots,
  lines,
  unread,
  current
}: {
  bots: readonly Bot[]
  lines: ReadonlyMap<string, LumaBotLine>
  /** Bots that said something new and how often, by `botRefKey`. */
  unread: ReadonlyMap<string, number>
  current: Bot | null
}): React.JSX.Element {
  const { pins } = useLumaPins()
  const { groups, open: openId } = useLumaGroups()
  const view = useLumaView()
  const { page, finding, pinRows } = view
  const faces = isLumaRail(view)
  const shownPins = pinRows * PINS_A_ROW
  const [unfolded, setUnfolded] = useState(false)
  const [dragged, setDragged] = useState<Bot | null>(null)
  const [naming, setNaming] = useState<GroupNaming | null>(null)
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))
  const { pinned, all } = arrangeLumaBots(bots, pins, lines)
  const menuFor = useBotMenu(pinned, faces ? null : (bot) => setNaming({ kind: 'new', bot: bot.id }))
  const shown = unfolded || faces ? pinned : pinned.slice(0, shownPins)
  const hidden = pinned.slice(shown.length)
  const group = groups.find(({ id }) => id === openId)
  const { listed, allPinnedInGroup } = listUnpinnedBots(all, pinned, group)
  const railPinned = faces ? shown.filter((entry) => !group || group.bots.includes(entry.bot.id)) : []
  const pinGridRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLElement>(null)
  const isCurrent = (bot: Bot): boolean =>
    page.kind === 'chat' && current !== null && isSameBot(bot, current)
  const activePinId =
    !faces && page.kind === 'chat' && current && shown.some((e) => isSameBot(e.bot, current))
      ? botRefKey(current)
      : null
  const activeRowId =
    page.kind === 'chat' &&
    current &&
    (listed.some((b) => isSameBot(b, current)) ||
      (faces && railPinned.some((e) => isSameBot(e.bot, current))))
      ? botRefKey(current)
      : null
  const pinSelBox = useSidebarSelectionSlider(
    pinGridRef,
    '.lm-pin[aria-current="true"]',
    activePinId
  )
  const rowSelBox = useSidebarSelectionSlider(
    listRef,
    '.lm-row-box[data-on], .lm-pin[aria-current="true"]',
    activeRowId
  )
  // The open chat already shows its question and its words, so its picture needs no mark.
  const markOf = (bot: Bot): Mark => {
    const count = unread.get(botRefKey(bot))
    return isCurrent(bot)
      ? null
      : lines.get(botRefKey(bot))?.waiting
        ? { kind: 'ask' }
        : count
          ? { kind: 'new', count }
          : null
  }
  const fresh = new Set(
    bots.flatMap((bot) => (markOf(bot) ? [null, groupOf(groups, bot.id)?.id ?? null] : []))
  )
  const propsOf = (bot: Bot): BotProps => ({
    bot,
    line: lines.get(botRefKey(bot)),
    current: isCurrent(bot),
    mark: markOf(bot),
    menu: menuFor(bot)
  })

  // The list may be read again while one is held.
  const draggedOf = ({ data }: DragEndEvent['active']): Bot | undefined =>
    bots.find((bot) => data.current && isSameBot(bot, data.current.bot))
  const onDragEnd = ({ active, over }: DragEndEvent): void => {
    setDragged(null)
    const bot = draggedOf(active)
    if (!bot || !over) {
      return
    }
    const target = String(over.id)
    if (target.startsWith(TAB_AREA)) {
      const next = groups.find(({ id }) => id === target.slice(TAB_AREA.length)) ?? null
      const mine = groupOf(groups, bot.id) ?? null
      if (next !== mine) {
        void placeInGroup(bot, next)
      }
      return
    }
    const from = pinned.findIndex((entry) => entry.bot === bot)
    if (target === LIST_AREA) {
      if (!String(active.id).startsWith(ROW)) {
        unpinLuma(pinOf(bot))
      }
      return
    }
    const to = pinned.findIndex((entry) => `pin:${entry.key}` === target)
    if (to < 0) {
      if (from < 0) {
        pinLuma(pinOf(bot))
      }
    } else if (to !== from) {
      // Dragged forward it takes the target's place; dragged back it lands after it.
      pinLuma(pinOf(bot), (from >= 0 && from < to ? pinned[to + 1]?.key : pinned[to]?.key) ?? null)
    }
  }

  return (
    <aside className="lm-side" data-rail={faces ? '' : undefined} aria-label="Bot 和对话">
      <div className="lm-side-top lm-drag">
        <LumaNavButton />
        <h1>对话</h1>
        <PlusMenu current={current} group={openId} />
      </div>
      <button
        type="button"
        className="lm-seek"
        aria-label="搜索"
        aria-expanded={finding}
        title="搜索（Ctrl K）"
        onClick={() => setLumaFinding(true)}
      >
        <LumaIcon name="search" />
        <span>搜索</span>
      </button>
      <DndContext
        sensors={sensors}
        accessibility={SPOKEN}
        collisionDetection={pointerWithin}
        onDragStart={({ active }) => setDragged(draggedOf(active) ?? null)}
        onDragCancel={() => setDragged(null)}
        onDragEnd={onDragEnd}
      >
        {faces ? null : pinned.length > 0 ? (
          <PinArea>
            <h2>置顶</h2>
            <div ref={pinGridRef} className="lm-pin-grid">
              <SelectionBg box={pinSelBox} />
              {shown.map((entry) => (
                <PinTile key={entry.key} entry={entry} {...propsOf(entry.bot)} faces={false} />
              ))}
            </div>
            {pinned.length > shownPins ? (
              <button
                type="button"
                className="lm-pin-more"
                aria-expanded={unfolded}
                onClick={() => setUnfolded(!unfolded)}
              >
                {unfolded
                  ? '收起'
                  : `另有 ${hidden.length} 个${hidden.some((entry) => markOf(entry.bot)) ? '，有新消息' : ''}`}
              </button>
            ) : null}
          </PinArea>
        ) : dragged ? (
          <PinHint />
        ) : null}
        {faces ? (
          <LumaMenuButton
            label={`分组：${group?.name ?? '全部'}`}
            align="start"
            className="lm-tab-pick"
            items={[
              { label: '全部', on: !group, onPick: () => openGroup(null) },
              ...groups.map(({ id, name }) => ({ label: name, on: id === openId, onPick: () => openGroup(id) }))
            ]}
          >
            <span>{group?.name ?? '全部'}</span>
            {[...fresh].some((id) => id !== openId && id !== null) ? <i /> : null}
          </LumaMenuButton>
        ) : (
          <LumaGroupTabs groups={groups} open={openId} fresh={fresh} naming={naming} onName={setNaming} />
        )}
        <ListArea listRef={listRef}>
          <SelectionBg box={rowSelBox} />
          {railPinned.map((entry) => (
            <PinTile key={entry.key} entry={entry} {...propsOf(entry.bot)} faces />
          ))}
          {listed.map((bot) => (
            <BotRow key={botRefKey(bot)} {...propsOf(bot)} faces={faces} />
          ))}
          {group && listed.length === 0 && !faces ? (
            <p className="lm-rows-none">
              {allPinnedInGroup
                ? '已全部置顶'
                : `「${group.name}」中暂无 Bot。可从「全部」拖至此标签，或在「更多」中选择「移到分组」。`}
            </p>
          ) : null}
        </ListArea>
        <DragOverlay dropAnimation={null} modifiers={[underPointer]}>
          {dragged ? <LumaAvatar bot={dragged} size={DRAGGED_SIZE} /> : null}
        </DragOverlay>
      </DndContext>
      {!faces ? <LumaUpdate sidebar /> : null}
    </aside>
  )
}

function PinArea({ children }: { children: React.ReactNode }): React.JSX.Element {
  const drop = useDroppable({ id: PIN_AREA })
  return (
    <section ref={drop.setNodeRef} className="lm-pins" aria-label="置顶">
      {children}
    </section>
  )
}

function PinHint(): React.JSX.Element {
  const drop = useDroppable({ id: PIN_AREA })
  return (
    <div ref={drop.setNodeRef} className="lm-pin-hint" data-over={drop.isOver ? '' : undefined}>
      拖到这里置顶
    </div>
  )
}

function ListArea({
  listRef,
  children
}: {
  listRef: React.RefObject<HTMLElement | null>
  children: React.ReactNode
}): React.JSX.Element {
  const drop = useDroppable({ id: LIST_AREA })
  return (
    <section
      ref={(node) => {
        drop.setNodeRef(node)
        listRef.current = node
      }}
      className="lm-rows"
      aria-label="Bot"
    >
      {children}
    </section>
  )
}

function PlusMenu({ current, group }: { current: Bot | null; group: string | null }): React.JSX.Element {
  const triggerRef = useRef<HTMLButtonElement>(null)
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <button ref={triggerRef} type="button" className="lm-round" aria-label="新建" title="新建">
          <LumaIcon name="plus" />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className="lm-menu"
          data-plus=""
          align="end"
          sideOffset={10}
          collisionPadding={12}
        >
          <DropdownMenu.Item
            disabled={!current}
            onSelect={() => (current ? void startLumaChat(current) : undefined)}
          >
            <LumaIcon name="chat" />
            <span>
              <b>新对话</b>
              <small>{current ? `和${current.name}开始新对话` : '请选择 Bot'}</small>
            </span>
          </DropdownMenu.Item>
          <DropdownMenu.Item
            onSelect={() =>
              openNewBotModal({ ...(group ? { group } : {}), returnFocusTo: triggerRef.current })
            }
          >
            <LumaIcon name="add" />
            <span>
              <b>新建 Bot</b>
              <small>设置名称和职责</small>
            </span>
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}
