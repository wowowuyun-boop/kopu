import { display, filled, type Cell, type Row } from '../../../../shared/luma/pages'

const tags = new Set(
  'section main article aside header footer h1 h2 h3 h4 h5 h6 p span div b strong i em small br hr ol ul li dl dt dd blockquote pre code details summary figure figcaption table thead tbody tfoot th tr td time mark style svg g path line circle rect polygon polyline ellipse text tspan title defs linearGradient radialGradient stop clipPath'.split(
    ' '
  )
)
const attrs = new Set(
  'id class style open title lang dir colspan rowspan viewBox preserveAspectRatio x y x1 y1 x2 y2 r rx ry cx cy d points width height opacity stroke stroke-width stroke-linecap stroke-dasharray stroke-linejoin stroke-opacity fill fill-rule fill-opacity transform font-size font-weight text-anchor dominant-baseline offset stop-color stop-opacity clip-path'.split(
    ' '
  )
)
const escape = (s: string): string =>
  s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const policy =
  "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-src 'none'; object-src 'none'; connect-src 'none'; script-src 'none'"
const tokens = [
  'page',
  'ink',
  'soft',
  'line',
  'text2',
  'font',
  'fs',
  'fs-m',
  'fs-s',
  'fs-t',
  'act',
  'on-act'
]

export function pageDocument(html: string, rows: Row[], theme: CSSStyleDeclaration): string {
  const vars = tokens.map((t) => '--lm-' + t + ':' + theme.getPropertyValue('--lm-' + t)).join(';') +
    ';color-scheme:' + (theme.getPropertyValue('color-scheme') || 'light')
  const source = document.createElement('template')
  // Template contents have an inert owner document. Never adopt those nodes into the app.
  source.innerHTML = html
  let budget = 512000
  const fill = (text: string, show: (v: Cell | undefined) => string = display): string =>
    filled(text, rows, (v) => {
      const out = budget > 0 ? show(v) : ''
      budget -= out.length
      return out
    })
  // In an attribute a number stays plain, so a width or a height still reads as one.
  const plain = (v: Cell | undefined): string =>
    typeof v === 'number' ? (Number.isNaN(v) ? '0' : String(v)) : display(v)
  const render = (root: Node, depth: number): string => {
    if (depth > 64 || budget <= 0) return ''
    if (root.nodeType === Node.TEXT_NODE) return escape(fill(root.textContent ?? ''))
    if (!(root instanceof Element) || !tags.has(root.localName)) return ''
    const tag = root.localName
    if (tag === 'style')
      return '<style>' + (root.textContent ?? '').replaceAll('<', '\\3c ') + '</style>'
    const props = Array.from(root.attributes)
      .filter((a) => attrs.has(a.name))
      .map((a) => ' ' + a.name + '="' + escape(fill(a.value, plain)) + '"')
      .join('')
    return (
      '<' +
      tag +
      props +
      '>' +
      Array.from(root.childNodes, (n) => render(n, depth + 1)).join('') +
      '</' +
      tag +
      '>'
    )
  }
  const body = Array.from(source.content.childNodes, (n) => render(n, 0)).join('')
  return (
    '<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="' +
    policy +
    '"><meta name="referrer" content="no-referrer"><style>:root{' +
    vars.replaceAll('<', '') +
    '}body{font:var(--lm-fs-m)/1.6 var(--lm-font);color:var(--lm-ink);background:var(--lm-page);margin:0;overflow-wrap:anywhere}svg{max-width:100%;fill:currentColor}*{box-sizing:border-box}</style></head><body>' +
    body +
    '</body></html>'
  )
}
