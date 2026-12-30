import { describe, expect, it } from 'vitest'
import { approvalWords } from './approval-words'

describe('approvalWords shortens folder paths in prompt while keeping full path in detail', () => {
  it('shows only folder name when asking to modify files in a folder and keeps full path in detail without duplicating', () => {
    const res = approvalWords({
      title: 'write',
      decisionReason: '要改你电脑上「D:\\工作\\季度项目\\预算表」里的文件',
      detail: 'D:\\工作\\季度项目\\预算表\\Q4.xlsx'
    })
    expect(res.ask).toBe('是否允许修改本机「预算表」里的文件？')
    expect(res.detail).toBe('D:\\工作\\季度项目\\预算表\\Q4.xlsx')
    expect(res.yes).toBe('允许')
    expect(res.no).toBe('拒绝')
  })

  it('reads as one plain question, whatever the guard calls it', () => {
    const ask = (decisionReason: string): string => approvalWords({ title: 'pwsh', decisionReason }).ask
    expect(ask('要在这个聊天里写入当前工作区')).toBe('是否允许在本次对话中修改工作区文件？')
    expect(ask('要把内容发到外面')).toBe('是否允许对外发送内容？')
    expect(ask('要改 Bot 自己的权限设置')).toBe('是否允许修改 Bot 自己的权限设置？')
    expect(ask('要删除「合同.docx」')).toBe('是否允许删除「合同.docx」？')
    expect(ask('可能要花钱')).toBe('是否允许执行可能产生费用的操作？')
  })

  it('keeps root drive letters readable as-is', () => {
    const res = approvalWords({
      title: 'pwsh',
      decisionReason: '要改你电脑上「D:\\」里的文件'
    })
    expect(res.ask).toBe('是否允许修改本机「D:\\」里的文件？')
    expect(res.detail).toBe('D:\\')
  })
})
