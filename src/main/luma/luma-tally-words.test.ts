import { describe, expect, it } from 'vitest'
import { daysSaid, moneySaid, numbersSaid, plainUnit, saysName, saysNumber, wantsNoted } from './luma-tally-words'

describe('a number the owner said', () => {
  it('is found in digits and in Chinese', () => {
    for (const [words, num] of [
      ['打印 28', '28'], ['打印28.50元', '28.5'], ['花了1,200', '1200'], ['打印２８', '28'], ['工资1.2万', '12000'], ['3千', '3000'], ['5k', '5000'],
      ['打印二十八', '28'], ['两百五', '250'], ['一百二', '120'], ['一千零五', '1005'], ['三万五', '35000'], ['十五块', '15'], ['一万两千三百四十五', '12345'],
      ['28块5', '28.5'], ['三块二', '3.2'], ['三块二毛五', '3.25'], ['5毛', '0.5'], ['一点五', '1.5'], ['一斤半', '1.5'], ['半斤', '0.5'], ['退了 30', '-30']
    ] as const) {
      expect([words, saysNumber(words, num)]).toEqual([words, true])
    }
  })
  it('is not one near it, a part of it, or a sum of two', () => {
    expect(saysNumber('打印 28', '2')).toBe(false)
    expect(saysNumber('打印 28', '280')).toBe(false)
    expect(saysNumber('打印 28', '28.5')).toBe(false)
    expect(saysNumber('打印 28，域名 18', '46')).toBe(false)
    expect(numbersSaid('今天吃了面').size).toBe(0)
  })
})

it('knows a name said in much the same words', () => {
  expect(saysName('记得明天交周报', '交周报')).toBe(true)
  expect(saysName('今天聊了 Acme 和 Globex', 'acme')).toBe(true)
  expect(saysName('明天给老王发合同终稿', '给王总发合同终稿')).toBe(true)
  expect(saysName('帮我看看这个网页', '转账给张三')).toBe(false)
  expect(saysName('随便', '…')).toBe(false)
})

it('takes only asking or a nod for wanting something noted down', () => {
  expect(['把这张发票记上', '录进去吧', '这些线索都存下来', '对', '可以'].map(wantsNoted)).toEqual(Array(5).fill(true))
  expect(['帮我看看这个网页', '你记得上次那家店吗', '总结一下这篇日记', '先不用记', '这个多少钱？'].map(wantsNoted)).toEqual(Array(5).fill(false))
})

describe('days the owner named', () => {
  const said = (words: string, today = '2027-01-02') => [...daysSaid(words, today)].toSorted()
  it('are read over a year\'s end', () => {
    expect(said('昨晚快递 35')).toEqual(['2027-01-01'])
    expect(said('大前天')).toEqual(['2026-12-30'])
    expect(said('前天和昨天')).toEqual(['2026-12-31', '2027-01-01'])
    expect(said('31号买的')).toEqual(['2026-12-31', '2027-01-31'])
    expect(said('12月3日')).toEqual(['2026-12-03', '2027-12-03'])
    expect(said('2026/12/3')).toEqual(['2026-12-03'])
    // 2027-01-02 is a Saturday.
    expect(said('周五招待')).toEqual(['2027-01-01', '2027-01-08'])
    expect(said('上周五招待，上上周五也是')).toEqual(['2026-12-18', '2026-12-25'])
  })
  it('are not read out of other words', () => {
    expect(['3号线 5 块', '800日元', '日用品 30', '打印 28 日用品 30', '月饼 88', '今天打印 28', '打印 28'].flatMap((words) => said(words))).toEqual([])
  })
})

it('knows a currency by its other names', () => {
  expect(['块', '块钱', '人民币', '円', '美金', '杯'].map(plainUnit)).toEqual(['元', '元', '元', '日元', '美元', '杯'])
  expect(moneySaid('打印 800 日元')).toEqual(['日元'])
  expect(moneySaid('打印 28 块')).toEqual([])
})
