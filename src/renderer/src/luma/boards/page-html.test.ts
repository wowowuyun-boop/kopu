// @vitest-environment happy-dom
import { expect, it } from 'vitest'
import { pageDocument } from './page-html'

it('only emits presentation markup, including for markup hidden in a cell', () => {
  const doc = pageDocument(
    `<base href="//example.invalid"><meta http-equiv="refresh" content="0;url=/">
 <link rel="dns-prefetch" href="//example.invalid"><img src="file:///secret">
 <script>parent.api.run()</script><iframe src="https://example.invalid"></iframe>
 <a target="_top" href="file:///secret">go</a><form action="/"><input type=file></form>
 <svg onload="window.api"><use href="file:///secret"/><text x="1">{{a.label}}</text></svg>
 <p title="{{a.label}}">{{sum n}}</p>`,
    [
      { id: 'a', label: '"><img src=x>', n: 1 },
      { id: 'b', n: 2 }
    ],
    document.documentElement.style
  )
  expect(doc).not.toMatch(
    /<(?:img|link|base|script|a |iframe|input|form|use)|refresh|onload|file:|window.api|parent.api/i
  )
  expect(doc).toContain('&lt;img src=x&gt;')
  expect(doc).toContain('>3</p>')
  expect(doc).toContain("default-src 'none'")
})
