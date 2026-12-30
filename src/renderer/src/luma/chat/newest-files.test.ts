import { expect, it } from 'vitest'
import { newestRows } from './newest-files'

it('gives a file handed over twice to the later reply, however its path is cased', () => {
  const told = new Map([
    ['a', ['C:\\w\\开销.xlsx', 'C:\\w\\说明.txt']],
    ['b', ['c:\\W\\开销.xlsx']]
  ])
  const newest = newestRows(['a', 'b'], told)
  expect(newest.get('c:\\w\\开销.xlsx')).toBe('b')
  expect(newest.get('c:\\w\\说明.txt')).toBe('a')
})

it('leaves files of the same name in different folders alone', () => {
  const newest = newestRows(['a', 'b'], new Map([['a', ['C:\\一\\index.html']], ['b', ['C:\\二\\index.html']]]))
  expect([...newest.values()]).toEqual(['a', 'b'])
})
