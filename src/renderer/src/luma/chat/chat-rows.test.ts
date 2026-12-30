import { expect, it } from 'vitest'
import type { NativeChatMessage } from '../../../../shared/native-chat/native-chat-types'
import { LUMA_CONTINUE_MESSAGE } from '../../../../shared/luma/limit-waits'
import { lumaRows } from './chat-rows'

let at = 0
const say = (role: 'user' | 'assistant' | 'system', text: string, more: Partial<NativeChatMessage> = {}): NativeChatMessage =>
  ({ id: `m${(at += 1)}`, role, timestamp: at, blocks: [{ type: 'text', text }], ...more }) as never
const shown = (messages: NativeChatMessage[]) =>
  lumaRows(messages, false).flatMap((row) => (row.kind === 'bot' || row.kind === 'me' ? [row.text] : []))

it('shows an answer given twice in one turn once, and the same words in two turns twice', () => {
  expect(shown([say('user', '发票怎么说'), say('assistant', 'Please send me the invoice.'), say('assistant', '“Please send me the invoice.”\n这类你常问，要不要建个专管的？\n[[新建:翻译]]')])).toEqual([
    '发票怎么说', '“Please send me the invoice.”\n这类你常问，要不要建个专管的？'
  ])
  expect(shown([say('user', '一'), say('assistant', '好。'), say('user', '二'), say('assistant', '好。')])).toEqual(['一', '好。', '二', '好。'])
  expect(shown([say('user', '一'), say('assistant', '先看一下。'), say('assistant', '看完了，没问题。')])).toEqual(['一', '先看一下。', '看完了，没问题。'])
})

it('says why a message was turned down, and why a new Bot could not say hello', () => {
  const none = { kind: 'agentSwitchFailed', agentSwitch: { toAgent: 'claude', cause: 'noAccount' } } as never
  const gone = { kind: 'providerRejected', detail: { text: 'unknown model option: ["x","y"]', audience: 'person' } } as never
  const mine = say('user', '测试')
  expect(lumaRows([mine], false, undefined, new Map([[mine.id, none]])).at(-1)).toMatchObject({ kind: 'trouble', how: 'failed', text: expect.stringContaining('继续使用原模型') })
  const hello = [say('user', '软件提示', { orcaNotice: 'bot-created' }), say('user', '软件提示', { orcaNotice: 'bot-created' })]
  const rows = lumaRows(hello, false, undefined, new Map(hello.map(({ id }) => [id, gone])))
  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({ kind: 'trouble', text: expect.stringContaining('当前模型不可用') })
})

it('renders legacy patrol messages in older chats as plain text', () => {
  expect(lumaRows([say('system', '看了最近的聊天', { id: 'orca:luma-patrol:R1a2b3c4d' })], false).find((row) => row.kind === 'bot')).toMatchObject({ text: '看了最近的聊天' })
})

const letter = (kind: string, said: string, who = '全能王'): Partial<NativeChatMessage> & { text: string } => {
  const head = `──── From: ORCA_SESSION_ID:A (orca_session_id:a) (${kind}) ────\nSubject: 问你一件事\n`
  const text = `${head}${said}\n[Reply: orca orchestration reply --id msg_1 --body '...']`
  return {
    text,
    from: {
      kind: 'agent',
      senders: [{ name: who, bot: true }],
      orchestration: {
        message: 'mail-notice',
        messages: [{ messageId: 'msg_1', content: { subject: [head.length - 6, head.length - 1], body: [head.length, head.length + said.length] } }]
      }
    } as never
  }
}
const mail = (kind: string, said: string): NativeChatMessage => {
  const { text, ...more } = letter(kind, said)
  return say('user', text, more)
}
const ran = (command: string): NativeChatMessage =>
  say('assistant', '', { blocks: [{ type: 'tool-call', name: 'pwsh', input: { command } }] as never })
const wrote = (path: string, state = 'completed'): NativeChatMessage =>
  say('assistant', '', { blocks: [{ type: 'tool-call', name: 'write_file', input: { file_path: path }, state }] as never })

it('draws another Bot’s question as one line, with none of the letter, its draft or its number', () => {
  const rows = lumaRows(
    [say('user', '记下 3000'), say('assistant', '记下了'), mail('question', '还有多少钱'), wrote('C:\\h\\reply.txt'),
      ran("orca orchestration reply --id msg_1 --body-file 'C:\\h\\reply.txt'"), say('assistant', '已经回了全能王，见 reply.txt'), say('user', '在吗'), say('assistant', '在')],
    false
  )
  expect(rows.find((row) => row.kind === 'mail')).toMatchObject({ who: '全能王', how: 'question', said: '还有多少钱', answer: '已经回了全能王，见 reply.txt' })
  expect(rows.flatMap((row) => (row.kind === 'bot' ? [[row.text, row.files.length]] : []))).toEqual([['记下了', 0], ['在', 0]])
  expect(JSON.stringify(rows.filter((row) => row.kind !== 'mail'))).not.toMatch(/From:|msg_1/)
  const answered = lumaRows([mail('question', '还有多少钱'), ran("orca orchestration reply --id msg_1 --body '还有 3000，it''s all'"), say('assistant', 'NO_REPLY')], false)
  expect(answered.find((row) => row.kind === 'mail')).toMatchObject({ answer: "还有 3000，it's all" })
})

it('shows what it tells the owner once the answer is back, and a text file made for them', () => {
  const rows = lumaRows([say('user', '问一下2'), wrote('ask.txt'), ran('orca luma ask 2 --question-file ask.txt'), say('assistant', '我问一下'), mail('status', '3000'), say('assistant', '还有 3000'), say('user', '写个清单'), wrote('C:\\h\\清单.txt'), say('assistant', '写好了')], false)
  expect(rows.flatMap((row) => (row.kind === 'bot' ? [[row.text, ...row.files]] : []))).toEqual([['我问一下'], ['还有 3000'], ['写好了', 'C:\\h\\清单.txt']])
  expect(rows.some((row) => row.kind === 'mail')).toBe(false)
  const drafts = lumaRows([say('user', '做个工具'), wrote('C:\\L\\Temp\\task.md'), wrote('C:\\h\\core.ps1'), wrote('C:\\h\\双击打开.vbs'), say('assistant', '做好了，双击「双击打开.vbs」')], false)
  expect(drafts.flatMap((row) => (row.kind === 'bot' ? row.files : []))).toEqual(['C:\\h\\双击打开.vbs'])
})

it('shows no card for a file it could not write, nor for a job’s draft', () => {
  // As it happened: the drafts were refused in one folder, then written in another and handed to a helper.
  const rows = lumaRows(
    [say('user', '做个改名工具'), wrote('C:\\Users\\a\\AppData\\Local\\Temp\\orca_rename_task_impl.md', 'failed'), wrote('C:\\h\\orca_rename_task_test.md', 'failed'),
      wrote('C:\\h\\task_impl.md'), ran("orca luma start --title '做改名工具' --task-file 'C:\\h\\task_impl.md' --back"), say('assistant', '开始做了，两项同时进行。')],
    false
  )
  expect(rows.flatMap((row) => (row.kind === 'bot' ? [[...row.files, ...row.wrote]] : []))).toEqual([[]])
})

const broke = (kind: string): NativeChatMessage => say('system', '', { blocks: [{ type: 'text', text: 'x', failure: { kind } }] } as never)
const trouble = (messages: NativeChatMessage[], verdict?: string) => {
  const opener = messages.find(({ role }) => role === 'user')!.id
  const settled = verdict ? (new Map([[opener, { verdict }]]) as never) : undefined
  return lumaRows(messages, false, settled).findLast((row) => row.kind === 'trouble')
}

it('offers the same words again when nothing came of them, and only the rest once something was done', () => {
  const picture = { type: 'image-ref', path: 'C:\\a.png' }
  const ask = say('user', '看看这张', { blocks: [{ type: 'text', text: '看看这张' }, picture] } as never)
  expect(trouble([ask, broke('providerUnavailable')])).toMatchObject({ how: 'failed', again: { label: '重试', text: '看看这张', images: ['C:\\a.png'] } })
  expect(trouble([say('user', '写个清单'), wrote('C:\\h\\清单.txt'), broke('somethingNew')])).toMatchObject({ again: { text: '刚才断了，接着做完', images: [] } })
})

it('offers nothing to press when an account, a limit or the length is in the way', () => {
  for (const kind of ['notSignedIn', 'contextFull', 'modelUnavailable']) {
    const row = trouble([say('user', '你好'), broke(kind)])
    expect(row).toMatchObject({ how: 'failed' })
    expect(row).not.toHaveProperty('again')
  }
})

it('tells a stop by the owner from a break, and a note from both', () => {
  expect(trouble([say('user', '你好'), say('assistant', '我先')], 'cancellation')).toMatchObject({ how: 'stopped', again: { label: '继续', text: '接着说' } })
  expect(trouble([say('user', '你好')], 'interruption')).toMatchObject({ how: 'cut', again: { label: '继续', text: '你好' } })
  const note = trouble([say('user', '你好'), say('assistant', '好'), say('system', '记住了一条', { id: 'orca:luma-note:1' })])
  expect(note).toMatchObject({ how: 'note', text: '记住了一条' })
  expect(note).not.toHaveProperty('again')
})

it('marks what the clock set off, once there is something said, in place of the plain time', () => {
  const nine = new Date(2026, 11, 25, 9).getTime()
  const run = (trigger: string) => say('user', '看看天气', { timestamp: nine + 40_000, automationRun: { trigger, scheduledFor: nine } } as never)
  const answer = say('assistant', '今天有雨', { timestamp: nine + 60_000 })
  expect(lumaRows([run('scheduled'), answer], false).map(({ kind, at }) => [kind, at])).toEqual([['timer', nine], ['bot', nine + 60_000]])
  expect(lumaRows([run('manual'), answer], false).map(({ kind }) => kind)).toEqual(['when', 'bot'])
  expect(lumaRows([run('scheduled')], false)).toEqual([])
})

it('gives no file for a page the reply shows in its own words, but does for one it hands over', () => {
  const files = (messages: NativeChatMessage[]) => lumaRows(messages, false).flatMap((row) => (row.kind === 'bot' ? row.files : []))
  const scratch = 'C:\\p\\chat-scratch\\ab\\meal-9f3a.html'
  expect(files([say('user', '弹卡片'), wrote(scratch), say('assistant', '在下面。\n\n::orca-visual{file="meal-9f3a.html" title="吃什么"}\n\n选吧')])).toEqual([])
  expect(files([say('user', '弹卡片'), wrote(scratch), say('assistant', '::orca-visual{file="meal-9f3a.html"}'), say('assistant', '好了')])).toEqual([])
  expect(files([say('user', '做个网页文件'), wrote('C:\\p\\bots\\b\\邀请.html'), say('assistant', '写好了：「邀请.html」')])).toEqual(['C:\\p\\bots\\b\\邀请.html'])
  expect(files([say('user', '做个网页文件'), wrote(scratch), say('assistant', '写好了：`meal-9f3a.html`')])).toEqual([scratch])
})

it('says once that it broke off when the program was closed halfway', () => {
  const asked = say('user', '删掉 a.csv')
  const rows = lumaRows([asked, say('system', 'DeepSeek Harness stopped while this response was in progress.', { id: 'x:turn-failure:1' })], false, new Map([[asked.id, { verdict: 'interruption' }]]) as never)
  expect(rows.flatMap((row) => (row.kind === 'trouble' ? [row.how] : []))).toEqual(['cut'])
})

it('marks what a turn says beside its question, and never shows the quiet mark, not even arriving', () => {
  const rows = (messages: NativeChatMessage[], working = false) => lumaRows(messages, working).flatMap((row) => (row.kind === 'bot' ? [[row.text, row.asks ?? false]] : []))
  const ask = ran("orca luma ask '小墨' '吃什么'")
  expect(rows([say('user', '问小墨'), say('assistant', '我问一下小墨。'), ask, say('assistant', 'NO_REPLY')])).toEqual([['我问一下小墨。', true]])
  expect(rows([say('user', '问小墨'), ask, say('assistant', '先说翻译：早安。\nNO_REPLY')])).toEqual([['先说翻译：早安。', true]])
  expect(rows([say('user', '问小墨'), ask, say('assistant', 'NO_RE')], true)).toEqual([])
})

it('says that nobody answered, with a way to ask again', () => {
  for (const text of ['小墨未回复，请重试。', '小墨处理失败，请重试。']) {
    expect(lumaRows([say('system', text, { id: 'orca:luma-silent:msg_3' })], false).at(-1)).toMatchObject({
      kind: 'trouble', again: { label: '重试', text: '再问小墨一次' }
    })
  }
  const rows = lumaRows([say('user', '问小墨'), say('system', '小墨没回话，这次没问到。', { id: 'orca:luma-silent:msg_1' })], false)
  expect(rows.at(-1)).toMatchObject({ kind: 'trouble', how: 'failed', again: { label: '重试', text: '再问小墨一次' } })
  expect(lumaRows([say('system', '小墨想了 5 分钟还没回。它回了我再告诉你。', { id: 'orca:luma-silent:msg_2' })], false).at(-1)).toMatchObject({ how: 'note' })
})

const outOf = (usageLimit: object): NativeChatMessage => say('system', '', { blocks: [{ type: 'text', text: 'x', failure: { kind: 'usageLimitReached', usageLimit } }] } as never)
it('puts a card where an account ran out, says when it goes on, and keeps one card for tries that failed', () => {
  const kinds = (messages: NativeChatMessage[]) => lumaRows(messages, false).map((row) => (row.kind === 'goes-on' ? row.text : row.kind))
  const goesOn = (): NativeChatMessage => say('user', LUMA_CONTINUE_MESSAGE)
  expect(kinds([say('user', '写个清单'), say('assistant', '我先'), outOf({ resetsAt: 5 }), goesOn(), say('assistant', '写好了')])).toEqual(['when', 'me', 'bot', 'limit', '额度已恢复，正在继续', 'bot'])
  expect(kinds([say('user', '写个清单'), outOf({}), goesOn(), outOf({}), goesOn(), outOf({})])).toEqual(['when', 'me', 'limit'])
  expect(kinds([say('user', '写个清单'), outOf({}), goesOn(), say('assistant', '好')])).toEqual(['when', 'me', 'limit', '正在重试', 'bot'])
})

it('says money ran out as such, with the same words to send again', () => {
  const gone = [say('user', '你好'), outOf({ window: 'credits' })]
  expect(trouble(gone)).toMatchObject({ how: 'failed', text: '余额不足，请充值后重试。', again: { label: '重试', text: '你好' } })
  const raw = [say('user', '你好'), say('system', '402 Insufficient Balance', { id: 'x:turn-failure:1' })]
  expect(trouble(raw)).toMatchObject({ how: 'failed', text: '余额不足，请充值后重试。', again: { text: '你好' } })
})

it('says of work made up for when it should have been, and shows news of timed work', () => {
  const eight = new Date(2026, 11, 25, 8).getTime()
  const run = say('user', '整理', { timestamp: eight + 3_600_000, automationRun: { trigger: 'scheduled', scheduledFor: eight, wait: { kind: 'deadline', at: eight } } } as never)
  const rows = lumaRows([run, say('assistant', '好了', { timestamp: eight + 3_700_000 })], false)
  expect(rows.map((row) => [row.kind, row.kind === 'timer' ? row.due : null])).toEqual([['timer', eight], ['bot', null]])
  expect(lumaRows([say('system', '到点了：喝水。', { id: 'orca:luma-timer:due:1' })], false).at(-1)).toMatchObject({ kind: 'trouble', how: 'told', text: '到点了：喝水。' })
})
