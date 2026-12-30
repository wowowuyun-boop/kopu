import { expect, it } from 'vitest'
import { answeredWith, isMailText, letterDrafts, mailKind } from './bot-mail'

it('tells a question from an answer, also when the letter was saved as one line', () => {
  const saved = '──── From: ORCA_SESSION_ID:A (orca_session_id:a) (question) ──── Subject: 问你一件事 还有多少'
  expect(isMailText(saved)).toBe(true)
  expect(mailKind(saved)).toBe('question')
  expect(mailKind(saved.replace('question', 'handoff'))).toBe('handoff')
  expect(mailKind('──── From: X (y) [HIGH] (status) ────\nSubject: Re: a')).toBe('answer')
})

it('knows a draft of a letter from a file made for the owner', () => {
  expect(letterDrafts({ command: "orca orchestration reply --id m --body-file 'C:\\a b\\reply.txt'" })).toEqual(['C:\\a b\\reply.txt'])
  expect(letterDrafts({ CommandLine: 'orca.cmd orchestration send --to bot:x --body-file r.md' })).toEqual(['r.md'])
  expect(letterDrafts({ command: "$t = 'C:\\h\\task.md'\norca luma start --title x --task-file $t --file 'C:\\h\\表.csv'" })).toEqual(['C:\\h\\task.md'])
  expect(letterDrafts({ command: 'type --body-file a.txt' })).toEqual([])
  expect(answeredWith({ command: 'orca orchestration reply --id m --body "有 3000 元"' })).toBe('有 3000 元')
  expect(answeredWith({ command: "orca orchestration send --body 'x'" })).toBeNull()
})
