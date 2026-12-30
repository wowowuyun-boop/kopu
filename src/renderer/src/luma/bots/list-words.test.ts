import { expect, it } from 'vitest'
import { listWords } from './list-words'

it('names a piece of code instead of showing it', () => {
  expect(listWords('python RATES = {"CNY": 1.0, "USD": 7.15} def convert(amount, src, dst):')).toBe('已发送代码')
  expect(listWords('import os print(os.getcwd())')).toBe('已发送代码')
  expect(listWords('html <!doctype html> <html><body>')).toBe('已发送代码')
  expect(listWords('bash npm install --save react')).toBe('已发送代码')
  expect(listWords('json {"a": 1, "b": {"c": 2}}')).toBe('已发送代码')
})

it('keeps the words said before the code', () => {
  expect(listWords('改好了，直接能跑： python def add(a, b): return a + b')).toBe('改好了，直接能跑')
})

it('leaves ordinary words alone, also when they name a language', () => {
  for (const line of ['我用 python 写好了，双击就能打开', '800。', 'Go to the shop (tomorrow) and buy; it is cheap', '2027-05-31 到期，这个信息是财务说的', 'css 改完了，标题 = 蓝色']) {
    expect(listWords(line)).toBe(line)
  }
})
