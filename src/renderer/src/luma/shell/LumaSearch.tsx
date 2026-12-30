import { useEffect, useMemo, useRef, useState } from 'react'
import { botRefKey, callBotRpc } from '@/lib/bot-hosts'
import type { Bot } from '../../../../shared/bot-types'
import type { BotChatSearchResult } from '../../../../shared/bots/bot-chat-search'
import type { LumaMadeFile } from '../../../../shared/luma/views'
import { cardsInLine } from '../../../../shared/luma/cards/card-text'
import { markdownPlainText } from '../../../../shared/markdown/markdown-plain-text'
import { listMadeFiles } from '../backend/luma-calls'
import { openLumaBot, openLumaChat } from '../bots/bot-actions'
import type { LumaBotLine } from '../bots/bot-lines'
import { LumaAvatar } from '../bots/LumaAvatar'
import { chatDay } from '../chat/failure-words'
import { openLumaFile, openLumaTerminal, placeOf } from '../open/open-actions'
import { LumaFileIcon, LumaIcon } from '../icons'
import { NAV_FOOT, NAV_TOP } from './nav-items'
import { SETTINGS_TABS } from '../settings/settings-tabs'
import { isLumaPanelOverlay, openLumaToday } from '../state/panel'
import { isLumaRail, openNewBotModal, readLumaView, setLumaFinding, showLumaPage } from '../state/view'

const EACH = 4
const WAIT_MS = 180

type FoundChat = { bot: Bot; chatId: string; text: string; at: number }
type Hit = { key: string; group: string; open: () => void; row: React.ReactNode; face?: true }

const same = (text: string, query: string): boolean =>
  text.toLocaleLowerCase().includes(query.toLocaleLowerCase())

async function findChats(bots: readonly Bot[], query: string): Promise<FoundChat[]> {
  const found = await Promise.all(
    bots.map((bot) =>
      callBotRpc<BotChatSearchResult>(bot, 'bots.chats.search', {
        botId: bot.id,
        query,
        limit: EACH
      })
        .then(({ chats, matches }) => {
          const hit = new Set(matches.flatMap((m) => (m.workerKeys === null ? [m.chatId] : [])))
          return chats
            .filter((chat) => hit.has(chat.chatId) && chat.preview && !chat.person)
            .map((chat) => ({
              bot,
              chatId: chat.chatId,
              text: markdownPlainText(cardsInLine(chat.preview ?? '')),
              at: chat.lastActiveAt
            }))
        })
        .catch(() => [])
    )
  )
  return found
    .flat()
    .toSorted((a, b) => b.at - a.at)
    .slice(0, EACH)
}

export function LumaSearch({
  bots,
  current,
  lines
}: {
  bots: readonly Bot[]
  current: Bot | null
  lines: ReadonlyMap<string, LumaBotLine>
}): React.JSX.Element {
  const [query, setQuery] = useState('')
  const [chats, setChats] = useState<readonly FoundChat[]>([])
  const [files, setFiles] = useState<readonly LumaMadeFile[]>([])
  const [asked, setAsked] = useState<string | null>(null)
  const [hot, setHot] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const typed = query.trim()

  useEffect(() => {
    let gone = false
    const timer = window.setTimeout(
      () => {
        void Promise.all([
          typed ? findChats(bots, typed) : [],
          listMadeFiles().catch(() => [])
        ]).then(([nextChats, nextFiles]) => {
          if (!gone) {
            setChats(nextChats)
            setFiles(
              nextFiles.filter(({ path, exists }) => exists && same(path, typed)).slice(0, typed ? EACH : 3)
            )
            setAsked(typed)
          }
        })
      },
      typed ? WAIT_MS : 0
    )
    return () => {
      gone = true
      window.clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a list refresh must not search again
  }, [typed])

  const hits = useMemo(() => {
    const close = (open: () => void) => () => {
      setLumaFinding(false)
      open()
    }
    const recent = bots
      .toSorted((a, b) => (lines.get(botRefKey(b))?.at ?? 0) - (lines.get(botRefKey(a))?.at ?? 0))
      .filter((bot) => !typed || same(bot.name, typed))
      .slice(0, typed ? EACH : 6)
    const nameOf = (id: string | null): string => bots.find((bot) => bot.id === id)?.name ?? ''
    const all: Hit[] = recent.map((bot) => ({
      key: `bot:${botRefKey(bot)}`,
      group: typed ? 'Bot' : '常用',
      open: close(() => openLumaBot(bot)),
      ...(typed ? {} : { face: true as const }),
      row: typed ? (
        <>
          <LumaAvatar bot={bot} size={32} />
          <span>{bot.name}</span>
        </>
      ) : (
        <>
          <LumaAvatar bot={bot} size={56} />
          <span>{bot.name}</span>
        </>
      )
    }))
    if (typed) {
      all.push(
        ...chats.map(({ bot, chatId, text, at }) => ({
          key: `chat:${chatId}`,
          group: '对话',
          open: close(() => openLumaChat(bot, chatId)),
          row: (
            <>
              <LumaAvatar bot={bot} size={32} />
              <span>{text}</span>
              <small>{`${bot.name}，${chatDay(at)}`}</small>
            </>
          )
        }))
      )
    }
    all.push(
      ...files.map((file) => ({
        key: `file:${file.id}`,
        group: typed ? '文件' : '最近的文件',
        open: close(() => {
          const bot = bots.find((entry) => entry.id === file.botId) ?? current
          if (bot) {
            openLumaBot(bot)
            openLumaFile(placeOf(bot), file.path)
          }
        }),
        row: (
          <>
            <LumaFileIcon path={file.path} />
            <span>{file.name}</span>
            <small>{[nameOf(file.botId), chatDay(file.at)].filter(Boolean).join('，')}</small>
          </>
        )
      })),
      ...[
        ...[...NAV_TOP, ...NAV_FOOT].filter(({ page }) => page.kind !== 'chat' && page.kind !== 'settings'),
        ...SETTINGS_TABS.map(({ id, ...tab }) => ({ ...tab, page: { kind: 'settings' as const, tab: id } }))
      ]
        .filter(({ name, words }) => !typed || same(`${name} ${words}`, typed))
        .slice(0, EACH)
        .map(({ page, name, icon }) => ({
          key: `page:${name}`,
          group: '打开',
          open: close(() => showLumaPage(page)),
          row: (
            <>
              <LumaIcon name={icon} />
              <span>{name}</span>
            </>
          )
        }))
    )
    if (typed && same('动态 最近 待办 等你决定 正在做 接下来 刚做好 待确认 正在处理 即将执行 已完成 今天', typed)) {
      all.push({
        key: 'page:dongtai',
        group: '打开',
        open: close(() => {
          const v = readLumaView()
          showLumaPage({ kind: 'chat' })
          openLumaToday(isLumaPanelOverlay(v.windowWidth, isLumaRail(v)))
        }),
        row: (
          <>
            <LumaIcon name="open" />
            <span>动态</span>
          </>
        )
      })
    }
    if (typed && same('新建 Bot 创建 助手 new bot', typed)) {
      all.push({
        key: 'new-bot',
        group: '打开',
        open: close(() => openNewBotModal()),
        row: (
          <>
            <LumaIcon name="add" />
            <span>新建 Bot</span>
            <small>设置名称和职责</small>
          </>
        )
      })
    }
    // Only for someone who asks for it by name.
    if (typed && current && same('终端 命令行 terminal', typed)) {
      all.push({
        key: 'terminal',
        group: '打开',
        open: close(() => {
          openLumaBot(current)
          openLumaTerminal(placeOf(current))
        }),
        row: (
          <>
            <LumaIcon name="screen" />
            <span>终端</span>
            <small>{current.name}的文件夹</small>
          </>
        )
      })
    }
    return all
  }, [bots, current, lines, typed, chats, files])

  useEffect(() => setHot(0), [typed])
  const at = Math.min(hot, hits.length - 1)
  useEffect(() => {
    list.current?.querySelector('[data-hot]')?.scrollIntoView({ block: 'nearest' })
  }, [at])

  const groups = [...new Set(hits.map((hit) => hit.group))]
  const onKeyDown = (event: React.KeyboardEvent): void => {
    if (event.nativeEvent.isComposing || hits.length === 0) {
      return
    }
    const faces = hits.filter((hit) => hit.face).length
    const inFaces = at < faces
    const step =
      event.key === 'ArrowDown'
        ? inFaces
          ? faces - at
          : 1
        : event.key === 'ArrowUp'
          ? at === faces && faces > 0
            ? -faces
            : inFaces
              ? 0
              : -1
          : inFaces && event.key === 'ArrowRight'
            ? 1
            : inFaces && event.key === 'ArrowLeft'
              ? -1
              : null
    if (step !== null) {
      event.preventDefault()
      setHot((at + step + hits.length) % hits.length)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      hits[at]?.open()
    }
  }

  return (
    <>
      <button
        type="button"
        className="lm-veil"
        aria-label="关闭搜索"
        tabIndex={-1}
        onClick={() => setLumaFinding(false)}
      />
      <div className="lm-find" role="dialog" aria-modal="true" aria-label="搜索">
        <header>
          <LumaIcon name="search" />
          <input
            value={query}
            autoFocus
            role="combobox"
            aria-expanded
            aria-controls="lm-found"
            aria-activedescendant={hits[at] ? `lm-hit-${at}` : undefined}
            aria-label="搜索"
            placeholder="搜索对话、Bot、文件或设置"
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onKeyDown}
          />
          <button type="button" onClick={() => setLumaFinding(false)}>
            Esc 关闭
          </button>
        </header>
        <div ref={list} id="lm-found" className="lm-find-list" role="listbox" aria-label="搜索结果">
          {groups.map((group) => {
            const mine = hits.flatMap((hit, index) => (hit.group === group ? [{ hit, index }] : []))
            const face = mine[0]?.hit.face === true
            return (
              <section key={group} role="group" aria-label={group}>
                <h3>{group}</h3>
                <div className={face ? 'lm-six' : group === '打开' ? 'lm-pair' : undefined}>
                  {mine.map(({ hit, index }) => (
                    <button
                      key={hit.key}
                      id={`lm-hit-${index}`}
                      type="button"
                      role="option"
                      tabIndex={-1}
                      className={face ? undefined : 'lm-line'}
                      aria-selected={index === at}
                      data-hot={index === at ? '' : undefined}
                      onPointerMove={() => setHot(index)}
                      onClick={hit.open}
                    >
                      {hit.row}
                    </button>
                  ))}
                </div>
              </section>
            )
          })}
          {typed && hits.length === 0 ? (
            <p className="lm-none" role="status">
              {asked === typed ? '未找到结果，请更换关键词' : '正在搜索…'}
            </p>
          ) : null}
        </div>
      </div>
    </>
  )
}
