import { useEffect, useMemo, useState } from 'react'
import { pageStamp, type PageFeed, type PagePatch, type PageSummary } from '../../../../shared/luma/pages'
import { useLumaFeed } from '../backend/luma-feed'
import { LUMA_HOME } from '../backend/luma-calls'
import { LumaIcon } from '../icons'
import { showInArea } from '../open/open-area'
import { useLumaPlace } from '../open/place-context'
import { CardShell } from '../chat/cards/CardShell'
import './boards.css'

export const usePages = (botId?: string, id?: string): PageFeed | null =>
  useLumaFeed<PageFeed>(LUMA_HOME, 'luma.pages.subscribe', { botId, id }).value

export function openBoard(home: string, page: PageSummary): void {
  showInArea(home, {
    kind: 'board',
    key: 'board:' + page.id,
    id: page.id,
    title: page.title,
    botId: page.botId
  })
}

/** The page is stored a moment after the reply ends; only then can one be missed. */
const SETTLE_MS = 6000

export function PageCard({
  patch,
  streaming
}: {
  /** Null: the reply's page can't be read. */
  patch: PagePatch | null
  streaming: boolean
}): React.JSX.Element {
  const { home, botId } = useLumaPlace()
  const feed = usePages(botId)
  const page = feed?.pages.find((p) => p.id === patch?.id && p.botId === botId)
  const stamp = useMemo(() => (patch ? pageStamp(patch) : ''), [patch])
  const missed = !patch || feed?.missed.some((m) => m.id === patch.id && m.stamp === stamp)
  const waiting = !streaming && !page && !missed
  const [late, setLate] = useState(false)
  useEffect(() => {
    if (!waiting) return
    const timer = window.setTimeout(() => setLate(true), SETTLE_MS)
    return () => window.clearTimeout(timer)
  }, [waiting])
  useEffect(() => {
    if (!page?.auto || streaming) return
    const key = 'luma.board.shown.' + JSON.stringify([botId, page.id])
    if (!localStorage.getItem(key)) {
      localStorage.setItem(key, '1')
      openBoard(home, page)
    }
  }, [botId, home, page, streaming])
  if (streaming || !page)
    return (
      <small className="lm-when">
        {streaming || !(missed || late) ? '正在整理页面…' : '页面保存失败，请让 Bot 重新发送。'}
      </small>
    )
  return (
    <CardShell label={page.title} line={null}>
      <button type="button" className="lm-board-link" onClick={() => openBoard(home, page)}>
        <LumaIcon name="bars" />
        <span>
          <b>{page.title}</b>
          <small>
            {missed ? '更新失败，已保留原页面' : `页面 · ${page.size} 条 · 第 ${page.rev} 版`}
          </small>
        </span>
        <LumaIcon name="forward" />
      </button>
    </CardShell>
  )
}
