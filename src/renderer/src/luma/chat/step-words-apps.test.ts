import { expect, it } from 'vitest'
import { readStep } from './step-words'

it('takes a step in a connected app for neither a search nor a page', () => {
  const run = { tools: [{ tool_slug: 'GMAIL_FETCH_EMAILS', arguments: {} }] }
  expect(readStep({ name: 'mcp__composio__COMPOSIO_MULTI_EXECUTE_TOOL', input: run }).kind).toBe('other')
  expect(readStep({ name: 'web_search', input: 'COMPOSIO_SEARCH_TOOLS' }).kind).toBe('other')
  expect(readStep({ name: 'web_search', input: { query: '天气' } }).kind).toBe('search')
})
