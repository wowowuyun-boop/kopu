import { useRef, useState } from 'react'
import { RecoverableRenderErrorBoundary } from '@/components/error-boundaries/RecoverableRenderErrorBoundary'
import { useAppStoreEntry } from '@/store/use-app-store-keys'
import { LumaFileIcon, LumaIcon } from '../icons'
import { LumaMenuButton, type LumaMenuItem } from '../shell/LumaMenu'
import { parseLocalFileUrl } from '../../../../shared/file-links/html-file-url'
import { Board } from '../boards/Board'
import { AlbumView } from './AlbumView'
import { FileView } from './FileView'
import { LettersView } from './LettersView'
import { useFileMenu } from './file-menu'
import {
  closeArea,
  closeInArea,
  copyWords,
  openOutside,
  type LumaPlace
} from './open-actions'
import {
  activateInArea,
  CHAT_MIN,
  OPEN_MIN,
  setOpenWide,
  setOpenWidth,
  type LumaArea,
  type LumaOpenItem
} from './open-area'
import { TerminalView } from './TerminalView'
import { WebView } from './WebView'

type ViewProps<K extends LumaOpenItem['kind']> = {
  item: Extract<LumaOpenItem, { kind: K }>
  place: LumaPlace
  active: boolean
}

/** A kind of thing the area shows. A later one, such as a board, adds its line here. */
const VIEWS: { [K in LumaOpenItem['kind']]: (props: ViewProps<K>) => React.JSX.Element | null } = {
  board: ({item})=><Board id={item.id} botId={item.botId}/>,
  web: ({ item, place, active }) => <WebView home={place.home} tabId={item.tabId} active={active} />,
  file: ({ item, place }) => <FileView path={item.path} place={place} />,
  album: ({ item, place }) => <AlbumView place={place} paths={item.paths} />,
  letters: ({ item }) => <LettersView id={item.key} letters={item.letters} />,
  terminal: ({ item, place, active }) => (
    <TerminalView place={place} tabId={item.tabId} active={active} />
  )
}

const nameOf = (path: string): string => path.split(/[\\/]/).pop() ?? path

function useItemName(
  item: LumaOpenItem,
  home: string
): { name: string; url: string | null; file?: string } {
  const tabs = useAppStoreEntry('browserTabsByWorktree', item.kind === 'web' ? home : null)
  const pages = useAppStoreEntry('browserPagesByWorkspace', item.kind === 'web' ? item.tabId : null)
  if (item.kind !== 'web') {
    return {
      name: item.kind === 'file' ? nameOf(item.path) : item.kind === 'board' || item.kind === 'album' || item.kind === 'letters' ? item.title : '终端',
      url: null,
      ...(item.kind === 'file' ? { file: item.path } : {})
    }
  }
  const tab = tabs?.find((entry) => entry.id === item.tabId)
  const page = pages?.find((entry) => entry.id === tab?.activePageId) ?? pages?.[0]
  const url = page?.url || tab?.url || ''
  const file = parseLocalFileUrl(url)?.filePath
  let host = ''
  try {
    host = new URL(url).hostname.replace(/^www\./, '')
  } catch {
    // Nothing opened yet.
  }
  return file
    ? { name: nameOf(file), url: null, file }
    : { name: page?.title || tab?.title || host || '新网页', url: url || null }
}

function ItemIcon({
  kind,
  file
}: {
  kind: LumaOpenItem['kind']
  file: string | undefined
}): React.JSX.Element {
  return file ? (
    <LumaFileIcon path={file} />
  ) : (
    <LumaIcon name={kind === 'board'?'bars':kind === 'web' ? 'globe' : kind === 'album' ? 'images' : kind === 'letters' ? 'chat' : 'screen'} />
  )
}

function ItemTab({
  item,
  place,
  on,
  alone
}: {
  item: LumaOpenItem
  place: LumaPlace
  on: boolean
  alone: boolean
}): React.JSX.Element {
  const { name, file } = useItemName(item, place.home)
  return (
    <div className="lm-open-tab" data-on={on && !alone ? '' : undefined}>
      <button
        type="button"
        role="tab"
        aria-selected={on}
        title={name}
        onClick={() => activateInArea(place.home, item.key)}
      >
        <ItemIcon kind={item.kind} file={file} />
        <span>{name}</span>
      </button>
      {alone ? null : (
        <button
          type="button"
          aria-label={`关闭${name}`}
          title="关闭"
          onClick={() => closeInArea(place.home, item)}
        >
          <LumaIcon name="close" />
        </button>
      )}
    </div>
  )
}

function ItemMenu({
  item,
  place
}: {
  item: LumaOpenItem
  place: LumaPlace
}): React.JSX.Element | null {
  const { url, file } = useItemName(item, place.home)
  const menu = useFileMenu(file, place)
  const items: LumaMenuItem[] = file
    ? menu
    : url
      ? [
          { label: '用默认浏览器打开', icon: 'globe', onPick: () => openOutside(url) },
          { label: '复制链接', icon: 'copy', onPick: () => copyWords(url) }
        ]
      : []
  return items.length > 0 ? <LumaMenuButton label="更多" items={items} /> : null
}

export function LumaOpenArea({
  area,
  place,
  width,
  wide
}: {
  area: LumaArea
  place: LumaPlace
  /** Null: too narrow for two columns, so it lies over the chat. */
  width: number | null
  wide: boolean
}): React.JSX.Element {
  const box = useRef<HTMLElement>(null)
  const [dragging, setDragging] = useState(false)
  const active = area.items.find((item) => item.key === area.active) ?? area.items[0]!
  const over = width === null
  const room = (): number => (box.current?.parentElement?.clientWidth ?? innerWidth) - CHAT_MIN
  const size = (next: number): void =>
    setOpenWidth(Math.max(OPEN_MIN, Math.min(next, Math.max(OPEN_MIN, room()))))
  return (
    <aside
      ref={box}
      className="lm-open"
      aria-label="打开的内容"
      data-wide={wide || over ? '' : undefined}
      data-over={over ? '' : undefined}
      style={wide || over ? undefined : { width }}
    >
      {wide || over ? null : (
        <div
          className="lm-open-edge"
          role="separator"
          aria-orientation="vertical"
          aria-label="拖动调整宽度"
          aria-valuenow={Math.round(width)}
          aria-valuemin={OPEN_MIN}
          tabIndex={0}
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId)
            setDragging(true)
          }}
          onPointerMove={(event) => {
            const right = box.current?.getBoundingClientRect().right
            if (dragging && right !== undefined) {
              size(right - event.clientX)
            }
          }}
          onPointerUp={() => setDragging(false)}
          onPointerCancel={() => setDragging(false)}
          onKeyDown={(event) => {
            const step = event.key === 'ArrowLeft' ? 40 : event.key === 'ArrowRight' ? -40 : 0
            if (step !== 0) {
              event.preventDefault()
              size(width + step)
            }
          }}
        />
      )}
      {/* A page inside swallows the pointer, so nothing under it hears a drag without this. */}
      {dragging ? <div className="lm-shield" /> : null}
      <header className="lm-open-top lm-drag">
        <div className="lm-open-tabs" role="tablist" aria-label="打开的内容">
          {area.items.map((item) => (
            <ItemTab
              key={item.key}
              item={item}
              place={place}
              on={item === active}
              alone={area.items.length === 1}
            />
          ))}
        </div>
        <ItemMenu key={active.key} item={active} place={place} />
        {over ? null : (
          <button
            type="button"
            className="lm-tool"
            aria-label={wide ? '还原' : '放大'}
            title={wide ? '还原' : '放大'}
            aria-pressed={wide}
            onClick={() => setOpenWide(!wide)}
          >
            <LumaIcon name={wide ? 'narrow' : 'wide'} />
          </button>
        )}
        <button
          type="button"
          className="lm-tool"
          aria-label="全部关闭并返回对话"
          title="关闭"
          onClick={() => closeArea(place.home)}
        >
          <LumaIcon name="close" />
        </button>
      </header>
      {area.items.map((item) => {
        // Pages and terminals keep running while another tab shows; a file is simply read again.
        const on = item === active
        const View = VIEWS[item.kind] as (props: {
          item: LumaOpenItem
          place: LumaPlace
          active: boolean
        }) => React.JSX.Element | null
        return on || item.kind === 'web' || item.kind === 'terminal' ? (
          <section key={item.key} className="lm-open-body" hidden={!on}>
            <RecoverableRenderErrorBoundary
              boundaryId="luma.open"
              surface="page"
              resetKey={item.key}
              title="加载失败"
              description="请重试，对话不受影响。"
            >
              <View item={item} place={place} active={on} />
            </RecoverableRenderErrorBoundary>
          </section>
        ) : null
      })}
    </aside>
  )
}
