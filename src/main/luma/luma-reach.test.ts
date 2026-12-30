import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

// 「全部权限」 comes with another branch (gongzuoqu). Merged without this file knowing it, the 「规则」 page would go on
// saying 「先问你」 to an owner who switched the asking off.
it('asks luma-workspace how far a Bot may go as soon as that is there', () => {
  const beside = (name: string): string => join(import.meta.dirname, name)
  if (existsSync(beside('luma-workspace.ts'))) {
    expect(readFileSync(beside('luma-reach.ts'), 'utf8')).toMatch(/from '\.\/luma-workspace'/)
  }
})
