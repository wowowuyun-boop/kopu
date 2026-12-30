import { useEffect, useState } from 'react'
import type { DiagnosticView } from '../../../../shared/luma/diagnostics'
import { call } from '../backend/luma-calls'
import { FolderRow } from './AboutPage'
import { logLines } from './log-words'

export function LogPage(): React.JSX.Element {
  const [view, setView] = useState<DiagnosticView>()
  const [note, setNote] = useState('')
  const [message, setMessage] = useState('')
  const [confirm, setConfirm] = useState(false)
  async function run(action: 'view' | 'on' | 'off' | 'clear' | 'export'): Promise<void> {
    try {
      const result = await call<DiagnosticView>('luma.diagnostics', {
        action, ...(action === 'export' ? { note, revision: view?.revision } : {})
      })
      setView(result)
      setMessage(action === 'export' ? result.folder ? '已保存为 ZIP，未发送。' : '日志已更新，请检查预览后重新导出。' : '')
      setConfirm(false)
    } catch { setMessage('操作失败，请重试。') }
  }
  useEffect(() => { void run('view') }, [])
  return <>
    <h2>日志</h2>
    <p>日志仅保存在本机，不会自动发送。最多 1 MB，自动清除旧记录。不记录对话内容、文件名、密钥和账号。</p>
    {view ? <>
      <div className="lm-set-card mt-3">
        <button type="button" className="lm-set-card-row" role="switch" aria-checked={view.enabled} onClick={() => void run(view.enabled ? 'off' : 'on')}>
          <span>记录运行情况</span><span className="lm-set-switch" aria-hidden />
        </button>
      </div>
      <h3>日志内容</h3>
      {view.text ? <ul className="max-h-64 overflow-auto select-text text-sm leading-6">
        {logLines(view.text).map((line, index) => <li key={index}>{line}</li>)}
      </ul> : <p>暂无日志</p>}
      <details className="my-2">
        <summary>预览导出内容</summary>
        <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all select-text text-xs">{view.text}</pre>
      </details>
      <div className="lm-two">
        <button type="button" className="lm-pill" onClick={() => void run('view')}>刷新</button>
        <button type="button" className="lm-pill" onClick={() => confirm ? void run('clear') : setConfirm(true)}>{confirm ? '确定清空' : '清空'}</button>
      </div>
      <h3>给开发者的备注</h3>
      <input className="lm-box" maxLength={300} value={note} onChange={(event) => setNote(event.target.value)} aria-label="附言" placeholder="选填，将原样写入压缩包。请勿填写隐私信息或密钥。" />
      <div className="lm-two">
        <button className="lm-big" data-yes="" type="button" onClick={() => void run('export')}>导出日志</button>
      </div>
      {view.folder ? <FolderRow name="导出的 ZIP" folder={view.folder} note="文件请检查后自行发送给开发者" /> : null}
    </> : null}
    <p role="status">{message}</p>
  </>
}
