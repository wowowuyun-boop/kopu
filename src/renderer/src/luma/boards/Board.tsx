import { LumaIcon } from '../icons'
import { LumaMenuButton } from '../shell/LumaMenu'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import {
  fieldsOf,
  type PageView,
  type Row,
  type PageEdit,
  type PageExport
} from '../../../../shared/luma/pages'
import { LUMA_HOME } from '../backend/luma-calls'
import { lumaError } from '../bots/bot-actions'
import { Grid, Part } from './Blocks'
import { usePages } from './PageCard'
import { PageFrame } from './PageFrame'

async function download(page: PageView, format: PageExport['format']): Promise<void> {
  const { id, botId, title, rev } = page
  const { content } = await callRuntimeRpc<{ content: string }>(LUMA_HOME, 'luma.pages.export', {
    id,
    botId,
    rev,
    format
  })
  const started = await window.api.fs.startDownloadedFile({
    suggestedName: title.replace(/[<>:"/\\|?*]/g, '_') + '.' + format
  })
  if (started.canceled) return
  const { transferId } = started
  try {
    for (let i = 0; i < content.length; i += 65536) {
      await window.api.fs.appendDownloadedFileChunk({
        transferId,
        contentBase64: content.slice(i, i + 65536)
      })
    }
    await window.api.fs.finishDownloadedFile({ transferId })
    toast.success('已保存')
  } catch (error) {
    await window.api.fs.cancelDownloadedFile({ transferId }).catch(() => {})
    throw error
  }
}

function Contents({ page: given }: { page: PageView }): React.JSX.Element {
  // The feed looks again only now and then; until it does, the page is what the last change gave back.
  const [mine, setMine] = useState<PageView | null>(null)
  const page = mine && mine.rev > given.rev ? mine : given
  const { id, botId, title, rev, back, layout, rows, history } = page
  const newest = useRef(0)
  useEffect(() => {
    newest.current = Math.max(newest.current, rev)
  }, [rev])
  const queue = useRef(Promise.resolve())
  const [tab, setTab] = useState('页面')
  const [draft, setDraft] = useState<{ row: Row; rev: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const columns = fieldsOf(rows, layout)
  const edit = (row: Row): void => setDraft({ row, rev })
  const send = async (data: PageEdit): Promise<void> => {
    const next = await callRuntimeRpc<PageView>(LUMA_HOME, 'luma.pages.edit', data)
    newest.current = next.rev
    setMine(next)
  }
  const change = async (data: PageEdit): Promise<void> => {
    if (busy) return
    setBusy(true)
    try {
      await send(data)
      setDraft(null)
    } catch (e) {
      lumaError(e)
    } finally {
      setBusy(false)
    }
  }
  // Ticks may come faster than they are stored: one after the other, each on what the one before left.
  const save = (row: Row): void => {
    queue.current = queue.current
      .then(() => send({ id, botId, rev: newest.current, row }))
      .catch(lumaError)
  }
  const restore = (v: number): void => void change({ id, botId, rev, restore: v })
  const undo = (): void => void change({ id, botId, rev, undo: true })
  const check = (k: string): boolean =>
    'blocks' in layout && layout.blocks.some((b) => b.check === k)
  return (
    <div className="lm-board">
      <header>
        <h2>{title}</h2>
        <small>
          {rows.length} 条 · 第 {rev} 版
        </small>
      </header>
      <nav>
        <div className="lm-seg" role="group" aria-label="视图">
          {['页面', '数据', '历史'].map((t) => (
            <button
              type="button"
              key={t}
              aria-pressed={tab === t}
              onClick={() => {
                setTab(t)
                setDraft(null)
              }}
            >
              {t}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="lm-big"
          data-plain=""
          disabled={!back || busy}
          onClick={undo}
        >
          撤销
        </button>
        <LumaMenuButton
          label="导出"
          className="lm-pill"
          items={(['xlsx', 'csv', 'md'] as const).map((format) => ({
            label: { xlsx: 'Excel', csv: 'CSV', md: 'Markdown' }[format],
            onPick: () => void download(page, format).catch(lumaError)
          }))}
        >
          导出 <LumaIcon name="down" />
        </LumaMenuButton>
        <button
          type="button"
          className="lm-pill"
          data-yes=""
          disabled={!columns.length}
          onClick={() =>
            edit({
              id: crypto.randomUUID(),
              ...Object.fromEntries(
                columns
                  .filter((k) => check(k) || rows.some((r) => typeof r[k] === 'boolean'))
                  .map((k) => [k, false])
              )
            })
          }
        >
          ＋ 添加
        </button>
      </nav>
      {draft ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void change({ id, botId, rev: draft.rev, row: draft.row })
          }}
        >
          {columns.map((k) => {
            const val = draft.row[k]
            const sample = val ?? rows.find((r) => r[k] != null)?.[k]
            const set = (v: string | number | boolean | null): void =>
              setDraft({ ...draft, row: { ...draft.row, [k]: v } })
            return (
              <label key={k}>
                {k}
                {check(k) || typeof sample === 'boolean' ? (
                  <input
                    type="checkbox"
                    checked={val === true}
                    onChange={(e) => set(e.target.checked)}
                  />
                ) : (
                  <input
                    type={typeof sample === 'number' ? 'number' : 'text'}
                    step="any"
                    value={String(val ?? '')}
                    onChange={(e) =>
                      set(
                        e.target.type === 'number'
                          ? e.target.value === ''
                            ? null
                            : e.target.valueAsNumber
                          : e.target.value
                      )
                    }
                  />
                )}
              </label>
            )
          })}
          <button type="button" className="lm-pill" onClick={() => setDraft(null)}>
            取消
          </button>
          <button
            type="submit"
            className="lm-pill"
            data-yes=""
            disabled={busy || draft.rev !== rev}
          >
            保存
          </button>
          {draft.rev !== rev ? <p>数据已更新，请取消后重新编辑。</p> : null}
        </form>
      ) : null}
      {tab === '历史' ? (
        history.toReversed().map((h) => (
          <div className="lm-board-task" key={h.rev}>
            <span>
              第 {h.rev} 版 · {h.by}
              <small>{new Date(h.at).toLocaleString()}</small>
            </span>
            {h.rev < rev ? (
              <button
                type="button"
                className="lm-pill"
                disabled={busy}
                onClick={() => restore(h.rev)}
              >
                恢复
              </button>
            ) : null}
          </div>
        ))
      ) : tab === '数据' ? (
        <Grid columns={columns} rows={rows} edit={edit} save={save} />
      ) : 'html' in layout ? (
        <PageFrame html={layout.html} rows={rows} />
      ) : (
        <div className="lm-board-parts">
          {layout.blocks.map((b, i) => (
            <Part block={b} key={i} rows={rows} edit={edit} save={save} />
          ))}
        </div>
      )}
    </div>
  )
}

export function Board({ id, botId }: { id: string; botId: string }): React.JSX.Element {
  const feed = usePages(botId, id)
  return feed?.current ? (
    <Contents key={JSON.stringify([botId, id])} page={feed.current} />
  ) : (
    <p>{feed ? '页面不存在' : '正在打开…'}</p>
  )
}
