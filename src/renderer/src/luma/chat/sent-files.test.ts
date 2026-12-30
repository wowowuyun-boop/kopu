import { expect, it } from 'vitest'
import { formatNativeChatFileReference } from '../../../../shared/native-chat/input/composer/agent-image-paste'
import { sentFiles } from './sent-files'

it('takes attached files out of the words, however the box wrote them', () => {
  const paths = ['C:\\work\\报价.xlsx', 'C:\\My Files\\七月 计划.docx', "D:\\a@b's.pdf"]
  const text = `${paths.map(formatNativeChatFileReference).join(' ')} 看一下这几个`
  expect(sentFiles(text)).toEqual({ text: '看一下这几个', files: paths })
  expect(sentFiles(`先看 ${formatNativeChatFileReference(paths[0]!)} 再说`)).toEqual({ text: '先看 再说', files: [paths[0]] })
})

it('leaves everything else as it was written', () => {
  for (const text of ['发给 @小林  看看', 'a@b.com', '@components/x.ts 改一下', '路径 C:\\work\\a.txt']) {
    expect(sentFiles(text)).toEqual({ text, files: [] })
  }
})
