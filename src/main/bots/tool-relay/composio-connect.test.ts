import { expect, it } from 'vitest'
import { safeLink } from './composio-connect'

it('checks the login origin against the requested app', () => {
  for (const url of [
    'http://connect.composio.dev',
    'https://connect.composio.dev.example.org',
    'https://github.com',
    'https://me@accounts.google.com',
    'https://accounts.google.com:444'
  ])
    expect(() => safeLink(url, 'gmail')).toThrow()
  expect(safeLink('https://accounts.google.com/', 'gmail')).toBe('https://accounts.google.com/')
})
