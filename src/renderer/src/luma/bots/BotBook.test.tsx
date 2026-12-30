// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Bot } from '../../../../shared/bot-types'
import type { LumaBook, LumaBookChange } from '../../../../shared/luma/book'

const mocks = vi.hoisted(() => ({ change: vi.fn(), confirm: vi.fn(), error: vi.fn() }))
vi.mock('../backend/book-calls', () => ({ changeBook: mocks.change, readBook: () => Promise.resolve() }))
vi.mock('@/components/dismiss/confirmation/confirmation-dialog-context', () => ({ useConfirmationDialog: () => mocks.confirm }))
vi.mock('./bot-actions', () => ({ lumaError: mocks.error }))
const { BotRules } = await import('./BotRules')
const { BotSkills } = await import('./BotSkills')

const bot = { id: 'a', name: '账本' } as Bot
const book = (more: Partial<LumaBook> = {}): LumaBook => ({
  skills: [
    { id: 's1', name: '按类报账', when: '报花销时', steps: ['先报一共多少', '再分开报'], on: true, at: 0 },
    { id: 's2', name: '看小票', when: '发照片时', steps: ['找金额'], on: false, at: 0 },
    { id: 's3', name: '撤销过的', when: 'x', steps: ['x'], on: true, at: 0, gone: 'undone' }
  ],
  rules: [{ id: 'r1', text: '先报数字', at: 1 }],
  reach: 'ask',
  ...more
})
const press = (name: string | RegExp, role = 'button'): Promise<void> => act(async () => void fireEvent.click(screen.getByRole(role, { name })))
beforeEach(() => {
  mocks.change.mockReset().mockImplementation(async (change: LumaBookChange) => (change.do === 'rule-add' ? book({ rules: [{ id: 'n', text: change.text, at: 1 }] }) : book()))
  mocks.confirm.mockReset().mockResolvedValue(true)
  mocks.error.mockReset()
})
afterEach(cleanup)

describe('技能', () => {
  it('shows what it learned, switches one off, and deletes only on a yes', async () => {
    render(<BotSkills bot={bot} book={book()} look={null} />)
    expect(screen.queryByText('撤销过的')).toBeNull()
    expect(screen.getByRole('switch', { name: '使用「看小票」' }).getAttribute('aria-checked')).toBe('false')
    await press('使用「按类报账」', 'switch')
    expect(mocks.change).toHaveBeenLastCalledWith({ do: 'skill-on', botId: 'a', id: 's1', on: false })
    await press(/按类报账/)
    const drop = (): Promise<void> => act(async () => void fireEvent.click(screen.getAllByRole('button', { name: '删除' })[0]!))
    mocks.confirm.mockResolvedValueOnce(false)
    await drop()
    expect(mocks.change).toHaveBeenCalledTimes(1)
    await drop()
    expect(mocks.change).toHaveBeenLastCalledWith({ do: 'skill-drop', botId: 'a', id: 's1', how: 'deleted' })
  })

  it('opens the one its line in the chat points to, and has a word when there is none', () => {
    const { container, rerender } = render(<BotSkills bot={bot} book={book()} look="s2" />)
    expect(container.querySelector('[data-look] b')?.textContent).toBe('看小票')
    expect(screen.getByRole('button', { name: /看小票/ }).getAttribute('aria-expanded')).toBe('true')
    rerender(<BotSkills bot={bot} book={book({ skills: [] })} look={null} />)
    expect(container.textContent).toContain('自动学习技能')
  })
})

describe('规则', () => {
  const box = (name: string): HTMLTextAreaElement => screen.getByLabelText(name)
  it('adds one with Enter, and leaves words still being composed alone', async () => {
    render(<BotRules bot={bot} book={book()} />)
    fireEvent.change(box('添加规则'), { target: { value: ' 说短一点 ' } })
    await act(async () => void fireEvent.keyDown(box('添加规则'), { key: 'Enter', isComposing: true }))
    expect(mocks.change).not.toHaveBeenCalled()
    await act(async () => void fireEvent.keyDown(box('添加规则'), { key: 'Enter' }))
    expect(mocks.change).toHaveBeenCalledWith({ do: 'rule-add', botId: 'a', text: '说短一点' })
    expect(box('添加规则').value).toBe('')
  })

  it('saves a change once, however it is left, and not at all on Esc or when emptied', async () => {
    render(<BotRules bot={bot} book={book()} />)
    const edit = async (text: string, leave: (area: HTMLTextAreaElement) => void): Promise<void> => {
      await press('先报数字')
      const area = box('编辑规则')
      fireEvent.change(area, { target: { value: text } })
      await act(async () => leave(area))
    }
    await edit('只报数字', (area) => {
      fireEvent.keyDown(area, { key: 'Enter' })
      fireEvent.blur(area)
    })
    expect(mocks.change.mock.calls).toEqual([[{ do: 'rule-edit', botId: 'a', id: 'r1', text: '只报数字' }]])
    await edit('不要了', (area) => {
      fireEvent.keyDown(area, { key: 'Escape' })
    })
    await edit('  ', (area) => void fireEvent.blur(area))
    expect(mocks.change).toHaveBeenCalledTimes(1)
  })

  it('keeps the words when they could not be saved', async () => {
    mocks.change.mockRejectedValue(new Error('没存上'))
    render(<BotRules bot={bot} book={book()} />)
    fireEvent.change(box('添加规则'), { target: { value: '说短一点' } })
    await press('添加')
    expect(mocks.error).toHaveBeenCalledOnce()
    expect(box('添加规则').value).toBe('说短一点')
  })

  it('locks only what is so: distinguishes ask, work, and all', () => {
    const { container, rerender } = render(<BotRules bot={bot} book={book({ reach: 'ask' })} />)
    const locked = (): string => [...container.querySelectorAll('.lm-rule-all')].map((line) => line.textContent).join()
    expect(locked()).toContain('写入文件、运行程序前需确认')
    rerender(<BotRules bot={bot} book={book({ reach: 'work' })} />)
    expect(locked()).toContain('工作区内免确认')
    expect(locked()).toContain('需确认')
    rerender(<BotRules bot={bot} book={book({ reach: 'all' })} />)
    expect(locked()).toContain('仅在使用付费工具和连接应用前确认')
    expect(container.querySelectorAll('.lm-rule-all button')).toHaveLength(0)
  })

  it('offers three to start with when there is none', async () => {
    render(<BotRules bot={bot} book={book({ rules: [] })} />)
    await press('先说结论')
    expect(mocks.change).toHaveBeenCalledWith({ do: 'rule-add', botId: 'a', text: '先说结论' })
  })
})
