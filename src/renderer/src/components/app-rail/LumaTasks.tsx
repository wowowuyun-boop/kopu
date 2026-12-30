import { useEffect, useState } from 'react'
import { ClipboardList, CheckCircle2, Circle, CircleAlert, ChevronDown, Search } from 'lucide-react'
import { Sheet, SheetContent, SheetTitle, SheetDescription } from '@/components/ui/sheet'
import { taskResultText, taskTimeMs, type LumaTask as Task } from './luma-task-row'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'

type Run = { id: string; objective: string; legacy: number }
const labels: Record<string, string> = {
  pending: '等待依赖',
  ready: '待分派',
  dispatched: '已委派',
  completed: '已完成',
  failed: '失败',
  blocked: '已阻塞'
}
const local = { kind: 'local' } as const
const silent = { suppressFeatureInteraction: true }

export function LumaTasks(): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const [runs, setRuns] = useState<Run[]>([])
  const [pick, setPick] = useState('')
  const [rows, setRows] = useState<Task[]>([])
  const [status, setStatus] = useState('')
  const [query, setQuery] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [reverse, setReverse] = useState(false)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    if (!open) {
      return
    }
    let disposed = false
    let timer: number | undefined
    setLoading(true)
    async function load() {
      try {
        const listed = await callRuntimeRpc<{ runs: Run[] }>(
          local,
          'orchestration.runList',
          {},
          silent
        )
        const options = listed.runs.filter((run) => !run.legacy)
        const run = options.find((row) => row.id === pick) ?? options[0]
        const tasks = run
          ? (
              await callRuntimeRpc<{ tasks: Task[] }>(
                local,
                'orchestration.taskList',
                { run: run.id },
                silent
              )
            ).tasks
          : []
        if (!disposed) {
          setRuns(options)
          setRows(tasks)
          setError('')
        }
      } catch (e) {
        if (!disposed) {
          setError(e instanceof Error ? e.message : String(e))
        }
      } finally {
        if (!disposed) {
          setLoading(false)
          timer = window.setTimeout(() => void load(), 5000)
        }
      }
    }
    void load()
    return () => {
      disposed = true
      window.clearTimeout(timer)
    }
  }, [open, pick, retry])
  const run = runs.find((row) => row.id === pick) ?? runs[0]
  const when = (row: Task) => taskTimeMs(row.completed_at ?? row.created_at)
  const visible = rows
    .filter(
      (row) =>
        (!status || row.status === status) &&
        [row.spec, row.task_title, row.display_name, row.result, row.id]
          .join(' ')
          .toLowerCase()
          .includes(query.toLowerCase().trim())
    )
    .sort((a, b) => (when(b) - when(a)) * (reverse ? -1 : 1))
  return (
    <>
      <button
        className="luma-tasks-trigger"
        title="委派任务"
        aria-label="委派任务"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <ClipboardList size={22} strokeWidth={1.7} />
      </button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent className="luma-tasks" overlayClassName="luma-tasks-overlay bg-black/30">
          <div className="luma-task-heading">
            <ClipboardList size={20} />
            <SheetTitle>委派任务</SheetTitle>
            <span className="luma-task-count">{visible.length}</span>
          </div>
          <SheetDescription className="sr-only">此电脑的任务编排记录，每五秒刷新</SheetDescription>
          <div className="luma-task-filters">
            <label>
              <Search size={16} />
              <input
                aria-label="搜索任务"
                placeholder="搜索任务"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <select
              aria-label="任务来源"
              value={run?.id ?? ''}
              onChange={(e) => setPick(e.target.value)}
            >
              {!run && <option value="">任务来源</option>}
              {runs.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.objective || r.id}
                </option>
              ))}
            </select>
            <select aria-label="状态" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">全部状态</option>
              {Object.entries(labels).map(([key, name]) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
            </select>
            <button onClick={() => setReverse(!reverse)}>时间 {reverse ? '↑' : '↓'}</button>
          </div>
          <div className="luma-task-list">
            {loading ? (
              <p>正在读取任务…</p>
            ) : error ? (
              <p role="alert">
                {error} <button onClick={() => setRetry(retry + 1)}>重试</button>
              </p>
            ) : visible.length === 0 ? (
              <p>{rows.length ? '没有匹配的任务' : '本机暂无委派任务'}</p>
            ) : (
              visible.map((row) => {
                const Icon =
                  row.status === 'completed'
                    ? CheckCircle2
                    : row.status === 'failed' || row.status === 'blocked'
                      ? CircleAlert
                      : Circle
                const title = row.task_title || row.display_name || row.spec
                const result = taskResultText(row.result)
                return (
                  <details key={row.id}>
                    <summary>
                      <span>
                        <strong>{title}</strong>
                        <small>{result || row.spec}</small>
                      </span>
                      <span className="luma-source">{run?.objective}</span>
                      <span className="luma-tag" data-phase={row.status}>
                        <Icon size={13} />
                        {labels[row.status] || row.status}
                      </span>
                      <time>
                        {new Date(when(row)).toLocaleString('zh-CN', {
                          month: '2-digit',
                          day: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit'
                        })}
                      </time>
                      <ChevronDown size={16} />
                    </summary>
                    <div className="luma-task-detail">
                      <h4>任务说明</h4>
                      <p>{row.spec}</p>
                      {result && (
                        <>
                          <h4>工人回报</h4>
                          <p>{result}</p>
                        </>
                      )}
                      <small>
                        {row.id} {row.assignee_handle}
                      </small>
                    </div>
                  </details>
                )
              })
            )}
          </div>
        </SheetContent>
      </Sheet>
    </>
  )
}
