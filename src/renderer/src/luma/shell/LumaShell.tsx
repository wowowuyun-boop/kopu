import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { RecoverableRenderErrorBoundary } from '@/components/error-boundaries/RecoverableRenderErrorBoundary'
import { useBots } from '@/lib/bot-catalog'
import { botRefKey } from '@/lib/bot-hosts'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { folderWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import type { Bot } from '../../../../shared/bot-types'
import { gistOf } from '../../../../shared/luma/bot-duty'
import { useLumaLimitWaits } from '../backend/luma-calls'
import { useLumaTimers } from '../backend/timers'
import { readLumaPurpose } from '../bots/bot-actions'
import { useLumaBotLines, useLumaBotTrees, type LumaBotLine } from '../bots/bot-lines'
import { LumaAvatar } from '../bots/LumaAvatar'
import { cubMood } from '../cub/use-faces'
import { useTalking } from '../state/talking'
import { LumaBotPanel, type PanelEnterMode } from '../bots/LumaBotPanel'
import { LumaNewBotModal } from '../bots/LumaNewBotModal'
import { useUnreadCounts, useUnseenBots } from '../bots/bot-seen'
import { Welcome } from '../welcome/Welcome'
import { LumaSettings } from '../settings/LumaSettings'
import { LumaTodayPanel } from '../today/LumaTodayPanel'
import { LumaTodayPill } from '../today/LumaTodayPill'
import { useTodayPillController, type TodayPillVisual } from '../today/today-pill'
import { LumaIcon } from '../icons'
import { calm } from '../state/look'
import { useMadeFiles, useMadeFilesNews } from '../state/made-files'
import {
  activeLumaRightSlot,
  canFitLumaRightPanel,
  closeLumaPanel,
  collapseLumaRight,
  isLumaPanelOverlay,
  onLumaPurpose,
  openLumaToday,
  toggleLumaPanel,
  useLumaPanelState,
  type LumaRightKind
} from '../state/panel'
import {
  selectTodayActivity,
  selectTodayFiles,
  selectTodayTimers,
  selectTodayWaits
} from '../today/today-data'
import { seedLumaPins, useLumaPins } from '../state/pins'
import { isLumaRail, openNewBotModal, toggleLumaFull, useLumaView, type NewBotRequest } from '../state/view'
import { useLumaMainBot } from '../backend/main-bot'
import { useAdoptedPages } from '../open/use-adopted-pages'
import { placeOf } from '../open/open-actions'
import { openWidthIn, useLumaOpen } from '../open/open-area'
import { useLumaPictures } from '../state/pictures'
import { LumaLightbox } from '../chat/LumaLightbox'
import { arrangeLumaBots } from './luma-list'
import { LumaNav, NavNewsContext } from './LumaNav'
import { LumaSidebar } from './LumaSidebar'
import { LumaTextMenu } from './LumaTextMenu'
import { useLumaCurrentBot } from './use-luma-current-bot'
import { useLumaKeys } from './use-luma-keys'

const LumaChatPane = lazy(() =>
  import('../chat/LumaChatPane').then((module) => ({ default: module.LumaChatPane }))
)
const PAGES = {
  assets: lazy(() => import('../pages/AssetsPage').then((module) => ({ default: module.AssetsPage }))),
  timers: lazy(() => import('../pages/TimersPage').then((module) => ({ default: module.TimersPage }))),
  links: lazy(() => import('../pages/LinksPage').then((module) => ({ default: module.LinksPage }))),
  usage: lazy(() => import('../pages/UsagePage').then((module) => ({ default: module.UsagePage }))),
  me: lazy(() => import('../pages/MePage').then((module) => ({ default: module.MePage })))
}
const LumaOpenArea = lazy(() =>
  import('../open/LumaOpenArea').then((module) => ({ default: module.LumaOpenArea }))
)
const LumaSearch = lazy(() =>
  import('./LumaSearch').then((module) => ({ default: module.LumaSearch }))
)

const MODAL_EXIT_MS = 160

export function LumaShell(): React.JSX.Element {
  const all = useBots()
  const bots = all.filter((bot) => bot.hostId === LOCAL_EXECUTION_HOST_ID)
  const activeWorktreeId = useAppStoreKey('activeWorktreeId')
  const priorityBotId =
    bots.find((bot) => folderWorkspaceKey(bot.folderWorkspaceId) === activeWorktreeId)?.id ?? null
  const lines = useLumaBotLines(bots, priorityBotId)
  const trees = useLumaBotTrees()
  const { pins, seeded } = useLumaPins()
  const view = useLumaView()
  const { page, finding, creating, windowWidth } = view
  const rail = isLumaRail(view)
  const main = useLumaMainBot(bots)
  useEffect(() => {
    if (!seeded && main) {
      seedLumaPins({ kind: 'bot', hostId: main.hostId, id: main.id })
    }
  }, [seeded, main])
  const { pinned, all: listed } = arrangeLumaBots(bots, pins, lines)
  const current = useLumaCurrentBot(bots, pinned[0]?.bot ?? listed[0] ?? null)
  useLumaKeys()
  const homes = bots.map((bot) => placeOf(bot).home).join('\n')
  useAdoptedPages(useMemo(() => (homes ? homes.split('\n') : []), [homes]))
  const open = useLumaOpen()
  const panelState = useLumaPanelState()
  const pictures = useLumaPictures()
  const place = current && page.kind === 'chat' ? placeOf(current) : null
  const area = place ? open.areas.get(place.home) : undefined
  const openWidth = openWidthIn(windowWidth, rail, open.width)
  const { files: madeFiles } = useMadeFiles()
  const limitWaits = useLumaLimitWaits().value?.waits
  const { waiting: todayWaiting, working: todayWorking } = useMemo(() => {
    const now = selectTodayActivity(bots, trees)
    return { ...now, working: [...now.working, ...selectTodayWaits(limitWaits ?? [], bots)] }
  }, [bots, trees, limitWaits])
  const rightSlot: LumaRightKind =
    page.kind === 'chat' && current
      ? activeLumaRightSlot({
          hasOpenArea: area !== undefined,
          windowWidth,
          rail,
          state: panelState
        })
      : null
  const panelOverlay = isLumaPanelOverlay(windowWidth, rail)
  const canDockToday = canFitLumaRightPanel(windowWidth, rail) && panelState.todayAuto === 'on'

  // Poll timers only while 「今天」 is actually visible on the chat page; unchanged payloads don't re-render.
  const canPollToday = page.kind === 'chat' && current !== null && rightSlot === 'today'
  const { timers: rawTimers } = useLumaTimers(canPollToday)
  const todayTimers = useMemo(() => selectTodayTimers(rawTimers, bots), [rawTimers, bots])
  const todayFiles = useMemo(() => selectTodayFiles(madeFiles, bots), [madeFiles, bots])
  const { visual: todayPill, popSeq: todayPillPopSeq } = useTodayPillController({
    loaded: madeFiles !== null,
    files: todayFiles,
    waitingCount: todayWaiting.length,
    panelOpen: rightSlot === 'today',
    pillVisible: page.kind === 'chat' && current !== null && rightSlot === null
  })

  // Persistent right-card state: never re-slides on startup, Bot switch, or 「今天」 <-> 「资料栏」 content swap;
  // slides in (280ms + stagger) only when opening from collapsed, slides out smoothly (200ms) when closing.
  const rightOpen = rightSlot === 'profile' || rightSlot === 'today'
  const curBotId = current?.id ?? null
  const hasAreaNow = area !== undefined
  const [rightMotion, setRightMotion] = useState<{
    open: boolean
    kind: 'profile' | 'today'
    botId: string | null
    hadArea: boolean
    mode: PanelEnterMode
    seq: number
  }>(() => ({
    open: rightOpen,
    kind: rightSlot === 'profile' ? 'profile' : 'today',
    botId: curBotId,
    hadArea: hasAreaNow,
    mode: 'idle',
    seq: 0
  }))
  const nextKind: 'profile' | 'today' =
    rightSlot === 'profile' || rightSlot === 'today' ? rightSlot : rightMotion.kind
  if (
    rightMotion.open !== rightOpen ||
    rightMotion.kind !== nextKind ||
    rightMotion.botId !== curBotId ||
    rightMotion.hadArea !== hasAreaNow
  ) {
    let mode = rightMotion.mode
    let seq = rightMotion.seq
    if (rightOpen) {
      if (rightMotion.hadArea && !hasAreaNow) {
        mode = 'switch'
        seq += 1
      } else if (!rightMotion.open) {
        mode = 'open'
        seq += 1
      } else if (
        rightMotion.kind !== nextKind ||
        (nextKind === 'profile' && rightMotion.botId !== curBotId)
      ) {
        mode = 'switch'
        seq += 1
      }
    } else if (rightMotion.open) {
      mode = 'idle'
    }
    setRightMotion({
      open: rightOpen,
      kind: nextKind,
      botId: curBotId,
      hadArea: hasAreaNow,
      mode,
      seq
    })
  }
  const shownRightKind = nextKind

  // Exit-aware New Bot modal hosting: keeps card mounted 160ms on close for smooth exit, interruptible on re-open.
  const [modalHost, setModalHost] = useState<{ request: NewBotRequest; closing: boolean; seq: number } | null>(() =>
    creating ? { request: creating, closing: false, seq: 1 } : null
  )
  const modalTimerRef = useRef<number | null>(null)
  useEffect(() => {
    if (modalTimerRef.current !== null) {
      window.clearTimeout(modalTimerRef.current)
      modalTimerRef.current = null
    }
    if (creating) {
      setModalHost((prev) => ({ request: creating, closing: false, seq: (prev?.seq ?? 0) + 1 }))
      return
    }
    if (calm()) {
      setModalHost(null)
      return
    }
    setModalHost((prev) => (prev ? { ...prev, closing: true } : null))
    modalTimerRef.current = window.setTimeout(() => {
      modalTimerRef.current = null
      setModalHost(null)
    }, MODAL_EXIT_MS)
  }, [creating])
  useEffect(
    () => () => {
      if (modalTimerRef.current !== null) {
        window.clearTimeout(modalTimerRef.current)
      }
    },
    []
  )

  const unseen = useUnseenBots(bots, lines, page.kind === 'chat' ? current : null)
  const unread = useUnreadCounts(bots, lines, unseen)
  const madeNews = useMadeFilesNews(lines, page.kind === 'assets')
  const waiting = bots.some((bot) => lines.get(botRefKey(bot))?.waiting)
  const chatNews = unread.size > 0 || waiting
  const news = useMemo(() => ({ chat: chatNews, assets: madeNews }), [chatNews, madeNews])
  const Page = page.kind in PAGES ? PAGES[page.kind as keyof typeof PAGES] : null

  return (
    <NavNewsContext value={news}>
    <div className="lm-app">
      <Welcome bot={main} page={page.kind} />
      <LumaNav />
      {Page ? (
        <>
          {view.narrow ? null : <LumaSidebar bots={bots} lines={lines} unread={unread} current={current} />}
          <Suspense fallback={<div className="lm-stage"><main className="lm-main" /></div>}>
            <Page bots={bots} current={current} />
          </Suspense>
        </>
      ) : page.kind === 'settings' ? (
        <>
          {view.narrow ? null : <LumaSidebar bots={bots} lines={lines} unread={unread} current={current} />}
          <LumaSettings tab={page.tab} />
        </>
      ) : (
        <>
          <LumaSidebar bots={bots} lines={lines} unread={unread} current={current} />
          <div className="lm-stage">
            <main
              className="lm-main"
              hidden={area !== undefined && open.wide && openWidth !== null}
            >
              {page.kind === 'chat' && current ? (
                <ChatHead
                  key={current.id}
                  bot={current}
                  line={lines.get(botRefKey(current))}
                  rightSlot={rightSlot}
                  panelOverlay={panelOverlay}
                  todayPill={todayPill}
                  todayPillPopSeq={todayPillPopSeq}
                />
              ) : (
                <div className="lm-main-top lm-drag" />
              )}
              <RecoverableRenderErrorBoundary
                boundaryId="luma.main"
                surface="page"
                resetKey={`${page.kind}:${current?.id ?? ''}`}
                title="页面加载失败"
                description="请重试，已有对话已保留。"
              >
                <Suspense fallback={null}>
                  {current ? (
                    <LumaChatPane key={current.id} bot={current} visible />
                  ) : (
                    <NoBots none={bots.length === 0} />
                  )}
                </Suspense>
              </RecoverableRenderErrorBoundary>
            </main>
            {area && place ? (
              <Suspense fallback={null}>
                <LumaOpenArea
                  key={place.home}
                  area={area}
                  place={place}
                  width={openWidth}
                  wide={open.wide}
                />
              </Suspense>
            ) : page.kind === 'chat' && current ? (
              <aside
                className="lm-right-card"
                aria-label={shownRightKind === 'profile' ? `${current.name}的资料` : '动态'}
                aria-hidden={!rightOpen || undefined}
                data-open={rightOpen ? '' : undefined}
                data-over={panelOverlay ? '' : undefined}
                inert={!rightOpen || undefined}
              >
                <Suspense fallback={null}>
                  {shownRightKind === 'profile' ? (
                    <LumaBotPanel
                      bare
                      bot={current}
                      open={rightOpen}
                      overlay={panelOverlay}
                      enterMode={rightMotion.mode}
                      enterSeq={rightMotion.seq}
                      onBackToToday={canDockToday && !panelOverlay ? closeLumaPanel : undefined}
                      onClose={() =>
                        panelOverlay ? closeLumaPanel() : collapseLumaRight(true)
                      }
                    />
                  ) : (
                    <LumaTodayPanel
                      bare
                      open={rightOpen}
                      overlay={panelOverlay}
                      enterMode={rightMotion.mode}
                      enterSeq={rightMotion.seq}
                      current={current}
                      waiting={todayWaiting}
                      working={todayWorking}
                      timers={todayTimers}
                      files={todayFiles}
                      onClose={() => collapseLumaRight(!panelOverlay)}
                    />
                  )}
                </Suspense>
              </aside>
            ) : null}
          </div>
        </>
      )}
      {finding ? (
        <Suspense fallback={null}>
          <LumaSearch bots={bots} current={current} lines={lines} />
        </Suspense>
      ) : null}
      {modalHost ? (
        <Suspense fallback={null}>
          <LumaNewBotModal
            key={modalHost.seq}
            request={modalHost.request}
            closing={modalHost.closing}
          />
        </Suspense>
      ) : null}
      <LumaTextMenu />
      {pictures ? <LumaLightbox shown={pictures} /> : null}
    </div>
    </NavNewsContext>
  )
}

/** Who this chat is with, top-left: monster, name, and one-line intro when written. Clicking toggles the profile panel. */
function ChatHead({
  bot,
  line,
  rightSlot,
  panelOverlay,
  todayPill,
  todayPillPopSeq
}: {
  bot: Bot
  line?: LumaBotLine
  rightSlot: LumaRightKind
  panelOverlay: boolean
  todayPill: TodayPillVisual
  todayPillPopSeq: number
}): React.JSX.Element {
  const { full } = useLumaView()
  const mood=cubMood(line?.working===true,line?.waiting===true,useTalking(bot.id))
  const [purpose, setPurpose] = useState('')
  useEffect(() => {
    let gone = false
    void readLumaPurpose(bot)
      .then((text) => !gone && setPurpose(text.trim()))
      .catch(() => {})
    const off = onLumaPurpose((botId, next) => {
      if (!gone && botId === bot.id) {
        setPurpose(next.trim())
      }
    })
    return () => {
      gone = true
      off()
    }
  }, [bot])
  return (
    <header className="lm-head lm-drag">
      <button
        type="button"
        className="lm-who"
        aria-expanded={rightSlot === 'profile'}
        title={rightSlot === 'profile' ? '收起资料栏' : '查看资料'}
        onClick={() => toggleLumaPanel(rightSlot)}
      >
        <LumaAvatar bot={bot} size={42} mood={mood} follow />
        <span>
          <b>{bot.name}</b>
          {purpose ? <small>{gistOf(purpose)}</small> : null}
        </span>
      </button>
      <div className="lm-head-right">
        {rightSlot === null ? (
          <LumaTodayPill
            visual={todayPill}
            popSeq={todayPillPopSeq}
            onClick={() => openLumaToday(panelOverlay)}
          />
        ) : null}
        {full ? (
          <button type="button" className="lm-round" aria-label="退出全屏" title="退出全屏（F11）" onClick={toggleLumaFull}>
            <LumaIcon name="narrow" />
          </button>
        ) : null}
      </div>
    </header>
  )
}

function NoBots({ none }: { none: boolean }): React.JSX.Element {
  const ready = useAppStoreKey('workspaceSessionReady')
  if (!none || !ready) {
    return (
      <div className="lm-blank" role="status">
        <p>正在打开…</p>
      </div>
    )
  }
  return (
    <div className="lm-blank">
      <h2>创建首个 Bot</h2>
      <p>设置名称和职责后即可开始对话。</p>
      <div className="lm-two">
        <button
          type="button"
          className="lm-big"
          data-yes=""
          onClick={() => openNewBotModal()}
        >
          新建 Bot
        </button>
      </div>
    </div>
  )
}
