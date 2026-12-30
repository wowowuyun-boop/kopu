// 授权码：在服务自己的网页上输入。码做大，一个按钮同时复制并打开网页，到网页时码已经在手里；关掉就是取消。
import { useEffect, useId, useState } from 'react'
import { createPortal } from 'react-dom'
import { LumaIcon } from '../icons'

export function DeviceCodeModal({
  code,
  onOpen,
  onClose
}: {
  code: string
  onOpen: () => void
  onClose: () => void
}): React.JSX.Element {
  const titleId = useId()
  const [copied, setCopied] = useState(false)
  const copy = (): Promise<void> =>
    window.api.ui.writeClipboardText(code).then(
      () => setCopied(true),
      () => setCopied(false)
    )
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])
  return createPortal(
    <>
      <button type="button" className="lm-veil" data-state="open" aria-label="取消连接" tabIndex={-1} onClick={onClose} />
      <div className="lm-modal-wrap">
        <div className="lm-modal lm-code-modal" data-state="open" role="dialog" aria-modal="true" aria-labelledby={titleId}>
          <button type="button" className="lm-round" aria-label="取消连接" title="取消连接" onClick={onClose}>
            <LumaIcon name="close" />
          </button>
          <h2 id={titleId} className="lm-modal-title">
            连接 GitHub
          </h2>
          <p>在 GitHub 页面输入授权码，完成后将自动连接。</p>
          <button
            type="button"
            className="lm-code-copy"
            aria-label={`复制授权码 ${code}`}
            onClick={() => void copy()}
          >
            <b>{code}</b>
            <span role="status">
              <LumaIcon name={copied ? 'check' : 'copy'} />
              {copied ? '已复制' : '复制'}
            </span>
          </button>
          <button type="button" className="lm-big" data-yes="" autoFocus onClick={() => void copy().then(onOpen)}>
            复制并打开 GitHub
          </button>
        </div>
      </div>
    </>,
    document.body
  )
}
