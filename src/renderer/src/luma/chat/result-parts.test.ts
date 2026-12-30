import { describe, expect, it } from 'vitest'
import { readLinkLine, resultParts } from './result-parts'

describe('resultParts', () => {
  it('makes cards only of addresses on a line of their own', () => {
    expect(
      resultParts(
        [
          '看了 [官网](https://a.com/x) 和别的，推荐这两个：',
          '',
          '- [京都观光](https://kyoto.travel/zh/) — 官方的交通和活动',
          '',
          '- **[岚山](https://b.jp/a_(b))**',
          '先看第一个。'
        ].join('\n')
      )
    ).toEqual([
      { kind: 'text', text: '看了 [官网](https://a.com/x) 和别的，推荐这两个：' },
      {
        kind: 'links',
        links: [
          { url: 'https://kyoto.travel/zh/', title: '京都观光', note: '官方的交通和活动' },
          { url: 'https://b.jp/a_(b)', title: '岚山', note: '' }
        ]
      },
      { kind: 'text', text: '先看第一个。' }
    ])
  })

  it('reads bare and labelled addresses, and leaves sentences and code alone', () => {
    expect(readLinkLine('https://a.com/b?c=1')).toEqual({ url: 'https://a.com/b?c=1', title: '', note: '' })
    expect(readLinkLine('官网：https://a.com')).toEqual({ url: 'https://a.com', title: '官网', note: '' })
    expect(readLinkLine('打开 https://a.com 然后登录')).toBeNull()
    expect(readLinkLine('| [a](https://a.com) | 1 |')).toBeNull()
    const code = '```\nhttps://a.com\n```'
    expect(resultParts(code)).toEqual([{ kind: 'text', text: code }])
  })

  it('keeps neighbouring pictures in one group', () => {
    expect(resultParts('做好了\n![一](C:/图/一.png)\n\n![二](%E4%BA%8C.png)')).toEqual([
      { kind: 'text', text: '做好了' },
      { kind: 'pictures', paths: ['C:/图/一.png', '二.png'] }
    ])
  })
})
