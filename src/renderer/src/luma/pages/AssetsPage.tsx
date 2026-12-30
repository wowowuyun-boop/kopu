import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ASSET_KINDS, assetKind, type AssetKind } from '../../../../shared/luma/asset-kinds'
import type { LumaMadeFile } from '../../../../shared/luma/views'
import type { Bot } from '../../../../shared/bot-types'
import {openBoard,usePages} from '../boards/PageCard'
import {openLumaBot} from '../bots/bot-actions'
import { LumaAvatar } from '../bots/LumaAvatar'
import { chatDay } from '../chat/failure-words'
import { LumaIcon } from '../icons'
import { useFileMenu } from '../open/file-menu'
import { LumaContextMenu } from '../shell/LumaMenu'
import { LumaChoice, LumaPick } from '../shell/LumaPick'
import { refreshMade, useMadeFiles } from '../state/made-files'
import { showLumaPage, useLumaView } from '../state/view'
import { AssetPreview, placeFor } from './AssetPreview'
import { AssetThumb } from './AssetThumb'
import { LumaPageFrame, type LumaPageProps } from './LumaPageFrame'

const PAGE = 80

const KIND_WORDS: Record<AssetKind, readonly [name: string, about: string]> = {
  document: ['文档', '文字、表格、演示稿、PDF'],
  picture: ['图片', '照片、海报、截图'],
  media: ['影音', '视频和音频'],
  tool: ['工具', '小程序和网页'],
  source: ['源文件', '代码和压缩包']
}
const DAYS = ['今天', '昨天', '更早'] as const
const dayOf = (at: number): (typeof DAYS)[number] => {
  const day = chatDay(at)
  return day === '今天' || day === '昨天' ? day : '更早'
}

function Card({
  file,
  maker,
  onOpen
}: {
  file: LumaMadeFile
  maker: Bot | undefined
  onOpen: () => void
}): React.JSX.Element {
  const menu = useFileMenu(file.exists ? file.path : undefined, placeFor(maker))
  const card = (
    <button
      type="button"
      className="lm-asset"
      data-gone={file.exists ? undefined : ''}
      title={file.name}
      onClick={onOpen}
    >
      <AssetThumb file={file} />
      <b>{file.name}</b>
      <small>
        {maker ? <LumaAvatar bot={maker} size={18} still /> : null}
        <span>{file.exists ? (maker?.name ?? '已删除的 Bot') : '不存在，请检查是否已移动或删除'}</span>
      </small>
    </button>
  )
  return file.exists ? (
    <LumaContextMenu items={menu}>{card}</LumaContextMenu>
  ) : (
    card
  )
}

export function AssetsPage({ bots, current }: LumaPageProps): React.JSX.Element {
  const { files, failed } = useMadeFiles()
  const { page } = useLumaView()
  const by = page.kind === 'assets' ? (page.bot ?? '') : ''
  const [kind, setKind] = useState<AssetKind | null>(null)
  const [query, setQuery] = useState('')
  const [shown, setShown] = useState(PAGE)
  const [open, setOpen] = useState<string | null>(null)
  const from = useRef<HTMLElement | null>(null)
  const closeView = useCallback(() => {
    setOpen(null)
    from.current?.focus()
  }, [])
  useEffect(() => {
    const look = (): void => void refreshMade()
    look()
    window.addEventListener('focus', look)
    return () => window.removeEventListener('focus', look)
  }, [])
  const makerOf = useMemo(() => new Map(bots.map((bot) => [bot.id, bot])), [bots])
  const boards=usePages()?.pages??[]
  const makers = bots.filter((bot) => bot.id === by || boards.some(p=>p.botId===bot.id) || files?.some(({ botId }) => botId === bot.id))
  const wanted = query.trim().toLocaleLowerCase()
  const matching=boards.filter(p=>(!by || p.botId===by) && p.title.toLocaleLowerCase().includes(wanted))
  const hasAny=Boolean(files?.length||boards.length)
  const found = (files ?? []).filter(
    (file) => (!by || file.botId === by) && file.name.toLocaleLowerCase().includes(wanted)
  )
  const count = (entry: AssetKind): number => found.filter(({ path }) => assetKind(path) === entry).length
  const listed = kind ? found.filter(({ path }) => assetKind(path) === kind) : found
  const seen = listed.slice(0, shown)
  const viewed = files?.find(({ path }) => path === open)
  const pick = (next: AssetKind | null): void => {
    setKind(next)
    setShown(PAGE)
    setOpen(null)
  }
  const tab = (id: AssetKind | null, name: string, many: number): React.JSX.Element => (
    <div key={name} className="lm-tab" data-on={kind === id ? '' : undefined}>
      <button type="button" aria-pressed={kind === id} onClick={() => pick(id)}>
        {name}
        <small>{many}</small>
      </button>
    </div>
  )
  const search = (
    <label className="lm-search-box">
      <LumaIcon name="search" />
      <input
        value={query}
        placeholder="搜索文件或页面"
        aria-label="搜索文件或页面"
        onChange={(event) => {
          setQuery(event.target.value)
          setShown(PAGE)
        }}
      />
    </label>
  )
  const bar = (
    <div className="lm-asset-bar">
      <div className="lm-tabs" role="group" aria-label="按类型筛选">
        <div className="lm-tabs-scroll">
          {tab(null, '全部', found.length+matching.length)}
          {ASSET_KINDS.filter((entry) => entry === kind || count(entry) > 0).map((entry) =>
            tab(entry, KIND_WORDS[entry][0], count(entry))
          )}
        </div>
      </div>
      <LumaPick
        name="按 Bot 筛选"
        shown={makers.find(({ id }) => id === by)?.name ?? '所有 Bot'}
        value={by}
        onPick={(bot) => {
          pick(null)
          showLumaPage({ kind: 'assets', ...(bot ? { bot } : {}) })
        }}
      >
        <LumaChoice value="" words="所有 Bot" />
        {makers.map((bot) => (
          <LumaChoice key={bot.id} value={bot.id} words={bot.name} />
        ))}
      </LumaPick>
    </div>
  )
  return (
    <LumaPageFrame
      title="资产"
      wide
      tools={hasAny ? search : null}
      top={hasAny ? bar : null}
      over={
        viewed ? (
          <AssetPreview
            key={viewed.path}
            file={viewed}
            maker={viewed.botId ? makerOf.get(viewed.botId) : undefined}
            current={current}
            onClose={closeView}
          />
        ) : null
      }
    >
      {files === null ? (
        <p role="status">{failed ? '加载失败，请重新打开此页。' : '正在加载…'}</p>
      ) : !hasAny ? (
        <div className="lm-empty">
          <LumaIcon name="box" />
          <h2>暂无资产</h2>
          <p>由 Bot 生成的文档、表格和图片将在此处显示。</p>
        </div>
      ) : (
        <>
          {kind ? <p className="lm-asset-about">{KIND_WORDS[kind][1]}</p> : null}
          {!kind && matching.length ? <section><h3>页面</h3><div className="lm-asset-grid">{matching.map(p=>{
            const bot=makerOf.get(p.botId)
            return <button type="button" key={JSON.stringify([p.botId,p.id])} className="lm-asset" disabled={!bot} onClick={()=>{if(bot){openLumaBot(bot);openBoard(placeFor(bot).home,p)}}}>
            <span className="lm-board-thumb"><LumaIcon name="bars"/>{p.size} 条</span><b>{p.title}</b><small>{bot?.name??'已删除的 Bot'}</small></button>
          })}</div></section>:null}
          {listed.length === 0 && (kind||!matching.length) ? (
            <p className="lm-none">
              {by && !wanted ? `${makerOf.get(by)?.name ?? 'Bot'}暂无资产。` : '未找到结果，请更换关键词或类型。'}
            </p>
          ) : null}
          {DAYS.map((day) => {
            const mine = seen.filter(({ at }) => dayOf(at) === day)
            return mine.length === 0 ? null : (
              <section key={day}>
                <h3>{day}</h3>
                <div className="lm-asset-grid">
                  {mine.map((file) => (
                    <Card
                      key={file.path}
                      file={file}
                      maker={file.botId ? makerOf.get(file.botId) : undefined}
                      onOpen={() => {
                        from.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
                        setOpen(file.path)
                      }}
                    />
                  ))}
                </div>
              </section>
            )
          })}
          {listed.length > shown ? (
            <button type="button" className="lm-more" onClick={() => setShown(shown + PAGE)}>
              查看更多 {listed.length - shown} 个
              <LumaIcon name="down" />
            </button>
          ) : null}
        </>
      )}
    </LumaPageFrame>
  )
}
