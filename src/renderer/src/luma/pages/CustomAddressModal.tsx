// 添加自定义地址：连接未列出的服务。
import { useEffect, useId, useState } from 'react'
import { createPortal } from 'react-dom'
import { parseCustomToolUrl } from './connector-tools'

export function CustomAddressModal({
  onAdd,
  onClose
}: {
  onAdd: (url: string) => Promise<string | null>
  onClose: () => void
}): React.JSX.Element {
  const titleId = useId()
  const [url, setUrl] = useState('')
  const [wrong, setWrong] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !event.isComposing && !busy) {
        event.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [busy, onClose])
  const add = async (): Promise<void> => {
    const checked = parseCustomToolUrl(url)
    if (!checked.ok) {
      setWrong(checked.error)
      return
    }
    setBusy(true)
    const trouble = await onAdd(checked.url)
    setBusy(false)
    if (trouble) {
      setWrong(trouble)
    } else {
      onClose()
    }
  }
  return createPortal(
    <>
      <button
        type="button"
        className="lm-veil"
        data-state="open"
        aria-label="关闭"
        tabIndex={-1}
        onClick={() => !busy && onClose()}
      />
      <div className="lm-modal-wrap">
        <div className="lm-modal" data-state="open" role="dialog" aria-modal="true" aria-labelledby={titleId}>
          <h2 id={titleId} className="lm-modal-title">
            添加自定义地址
          </h2>
          <form
            className="lm-modal-form gap-3"
            onSubmit={(event) => {
              event.preventDefault()
              void add()
            }}
          >
            <p className="text-sm">用于连接未列出的服务。请仅添加来源可信的地址。</p>
            <label className="flex flex-col gap-1 text-sm">
              <span>服务地址</span>
              <input
                className="lm-box"
                value={url}
                autoFocus
                autoComplete="off"
                spellCheck={false}
                placeholder="https://"
                onChange={(event) => {
                  setUrl(event.target.value)
                  setWrong('')
                }}
              />
            </label>
            {wrong ? (
              <p className="lm-wrong" role="alert">
                {wrong}
              </p>
            ) : null}
            <div className="lm-modal-foot">
              <button type="button" className="lm-big" data-plain="" disabled={busy} onClick={onClose}>
                取消
              </button>
              <button type="submit" className="lm-big" data-yes="" disabled={busy || !url.trim()}>
                {busy ? '连接中…' : '连接'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </>,
    document.body
  )
}
