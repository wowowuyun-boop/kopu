import { useEffect, useState } from 'react'
import type { Row } from '../../../../shared/luma/pages'
import { pageDocument } from './page-html'

export function PageFrame({ html, rows }: { html: string; rows: Row[] }): React.JSX.Element {
  const [doc, setDoc] = useState('')
  useEffect(() => {
    const root = document.documentElement
    const update = (): void => setDoc(pageDocument(html, rows, getComputedStyle(root)))
    const observer = new MutationObserver(update)
    observer.observe(root, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] })
    update()
    return () => observer.disconnect()
  }, [html, rows])
  // A sandboxed srcdoc frame can stay blank when an empty document is replaced in place.
  return doc ? <iframe key={doc} title="自定义页面" sandbox="" referrerPolicy="no-referrer" srcDoc={doc} /> : <></>
}
