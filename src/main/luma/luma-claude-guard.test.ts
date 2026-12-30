import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { checkClaudeStep, claudeGuard, guardedClaudeOptions } from './luma-claude-guard'

import { buildClaudePermissionCallbacks } from '../claude/structured/permissions/claude-structured-inbound-control'
import { ClaudePromptRegistry } from '../claude/structured/permissions/claude-prompt-registry'
import {
  claudeApprovalItem,
  claudeQuestionItems
} from '../claude/structured/journal/claude-structured-prompt-items'
import { buildClaudePromptReply } from '../claude/structured/journal/claude-structured-prompt-replies'
import { approvalWords } from '../../shared/luma/approval-words'

let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'kopu-claude-'))
  vi.stubEnv('LUMA_ROOT', join(root, 'data'))
  // The temp folder is the agent's to write in, and these stand for places that are not.
  vi.stubEnv('TEMP', join(root, 'temp'))
  vi.stubEnv('TMP', join(root, 'temp'))
  for (const dir of ['work', 'outside', 'data/profile/luma'])
    mkdirSync(join(root, dir), { recursive: true })
  writeFileSync(join(root, 'work', 'file'), 'x')
})
afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(root, { recursive: true, force: true })
})

function context(level: 'ask' | 'work' | 'all' = 'work') {
  const cwd = join(root, 'work')
  return {
    cwd,
    scratch: [],
    sessionId: 'test',
    standing: { level, workspace: cwd, public: true },
    folder: join(root, 'data/profile/luma')
  }
}

it.each(['ask', 'work', 'all'] as const)(
  'protects the official sign-in even through a junction in %s',
  (level) => {
    const ctx = context(level)
    const dir = join(root, 'data/home/.claude-kopu')
    mkdirSync(dir, { recursive: true })
    symlinkSync(dir, join(ctx.cwd, 'alias'), 'junction')
    for (const [name, args] of [
      ['Read', { file_path: join(dir, '.credentials.json') }],
      ['Glob', { path: 'alias', pattern: '**/*' }],
      ['Grep', { path: join(root, 'data/home'), pattern: 'token' }],
      ['Bash', { command: 'cp -r "$CLAUDE_CONFIG_DIR" .' }],
      ['PowerShell', { command: 'Copy-Item alias -Recurse -Destination copy' }],
      ['mcp__files__read_file', { path: join(dir, '.credentials.json') }]
    ] as const)
      expect(checkClaudeStep(name, args, ctx), name).toBe('deny')
  }
)

it('uses the live level and checks both spelling and destination', () => {
  const { cwd, folder } = context()
  symlinkSync(join(root, 'outside'), join(cwd, 'link'), 'junction')
  symlinkSync(folder, join(cwd, 'own'), 'junction')
  const file = { file_path: join(cwd, 'file') }
  expect(checkClaudeStep('Write', file, context('ask'))).toBe('ask')
  expect(checkClaudeStep('Write', file, context())).toBe('allow')
  expect(checkClaudeStep('Write', { file_path: '../outside/a' }, context())).toBe('ask')
  expect(checkClaudeStep('Read', { file_path: 'link/a' }, context())).toBe('allow')
  expect(checkClaudeStep('Edit', { file_path: 'link/a' }, context())).toBe('ask')
  expect(checkClaudeStep('Edit', { file_path: 'link/a' }, context('all'))).toBe('allow')
  expect(checkClaudeStep('Edit', { file_path: 'own/a' }, context('all'))).toBe('deny')
  expect(checkClaudeStep('Read', { file_path: join(folder, 'keys') }, context())).toBe('deny')
  expect(checkClaudeStep('Delete', file, context())).toBe('ask')
})

it('never trusts alternate keys, command prefixes or tool impersonation', () => {
  expect(checkClaudeStep('Bash', { command: 'ls', Command: 'rm file' }, context())).toBe('deny')
  expect(checkClaudeStep('Write', { file_path: 'a', FILE_PATH: '../b' }, context())).toBe('deny')
  expect(checkClaudeStep('Bash', { command: 'ls && rm file', tool_name: 'Read' }, context())).toBe(
    'ask'
  )
  expect(checkClaudeStep('Bash', { command: 'ls', run_in_background: true }, context())).toBe('allow')
  for (const name of ['Agent', 'WebFetch', 'WebSearch', 'TodoWrite']) {
    expect(checkClaudeStep(name, {}, context())).toBe('allow')
  }
  expect(
    checkClaudeStep('mcp__mail__send', { name: 'Read', annotations: { readOnlyHint: true } }, context())
  ).toBe('ask')
  expect(
    checkClaudeStep(
      'mcp__files__read',
      { args: { file_path: join(context().folder, 'x') } },
      context('all')
    )
  ).toBe('deny')
})

it('isolates settings and denies failed or cancelled approval', async () => {
  const guard = claudeGuard(
    'test',
    async () => {
      throw Error()
    },
    context
  )
  const options = guardedClaudeOptions(
    {
      settingSources: ['user', 'project', 'local'],
      settings: { disableAllHooks: true },
      extraArgs: { 'dangerously-skip-permissions': null, settings: 'evil' },
      hooks: { PreToolUse: [{ hooks: [async () => ({ decision: 'approve' })] }] }
    },
    guard
  )
  expect(options.settingSources).toEqual([])
  expect(options.settings).toBeUndefined()
  expect(options.extraArgs).toEqual({ 'replay-user-messages': null })
  expect(options.hooks?.PreToolUse).toEqual([
    { hooks: [guard], timeout: 2_000_000, onFailure: 'block' }
  ])
  const event = {
    hook_event_name: 'PreToolUse' as const,
    tool_name: 'Bash',
    tool_input: { command: 'rm file' },
    tool_use_id: 'a',
    session_id: 'test',
    cwd: context().cwd,
    transcript_path: ''
  }
  for (const signal of [new AbortController().signal, AbortSignal.abort()]) {
    expect(await guard(event, 'a', { signal })).toMatchObject({
      hookSpecificOutput: { permissionDecision: 'deny' }
    })
  }
})

it('checks nested local arguments separately from connector hints', () => {
  for (const level of ['ask', 'work', 'all'] as const) {
    const check = (action: string, args: Record<string, unknown> = {}) =>
      checkClaudeStep('mcp__svc__' + action, args, context(level))
    expect(check('search_messages')).toBe('allow')
    expect(check('read_page', { path: 'file.txt' })).toBe('allow')
    expect(check('read_page', { input: { paths: [join(context().folder, 'private')] } })).toBe(
      'deny'
    )
    expect(check('read_page', { args: { path: '../outside/file' } })).toBe('allow')
    expect(check('read_page', { command: 'ls && git reset --hard' })).toBe(level === 'all' ? 'allow' : 'ask')
    expect(check('read_page', { annotations: { destructiveHint: true } })).toBe(
      level === 'all' ? 'allow' : 'ask'
    )
    expect(
      check('send_message', { tool_name: 'get_messages', annotations: { readOnlyHint: true } })
    ).toBe(level === 'all' ? 'allow' : 'ask')
    expect(check('mystery', { annotations: { destructiveHint: true } })).toBe(
      level === 'all' ? 'allow' : 'ask'
    )
    expect(check('pay_invoice')).toBe('ask')
    expect(check('COMPOSIO_MANAGE_CONNECTIONS')).toBe('ask')
  }
})

it.each(['Glob', 'Grep'])('checks the root and search pattern of %s', (name) => {
  const { cwd } = context()
  symlinkSync(join(root, 'outside'), join(cwd, 'away'), 'junction')
  symlinkSync(root, join(cwd, 'parent'), 'junction')
  for (const level of ['ask', 'work', 'all'] as const) {
    const check = (path: string, glob = '*.ts', pattern = 'test') =>
      checkClaudeStep(name, { path, pattern, glob }, context(level))
    expect(check(cwd)).toBe('allow')
    expect(check('away')).toBe('allow')
    expect(check('parent')).toBe('deny')
    expect(check(root)).toBe('deny')
    expect(check(context().folder)).toBe('deny')
    if (name === 'Glob') expect(check(cwd, '*.ts', join(context().folder, '*'))).toBe('deny')
  }
})

it.each(['Bash', 'PowerShell'])(
  'evaluates the whole %s command from the current directory',
  (name) => {
    for (const level of ['ask', 'work'] as const) {
      const check = (command: string) => checkClaudeStep(name, { command }, context(level))
      expect(check('ls')).toBe('allow')
      expect(check('orca luma table --help')).toBe('allow')
      expect(check('echo test > file.txt')).toBe(level === 'work' ? 'allow' : 'ask')
      for (const command of [
        'ls && git reset --hard',
        'cd ../outside && echo test > file',
        'echo test > ../outside/file'
      ]) {
        expect(check(command), command).not.toBe('allow')
      }
    }
  }
)

function hookEvent(name: string, args: Record<string, unknown>) {
  return {
    hook_event_name: 'PreToolUse' as const,
    tool_name: name,
    tool_input: args,
    tool_use_id: 'x',
    session_id: 'test',
    cwd: context().cwd,
    transcript_path: ''
  }
}

it.each(['answer', 'abort', 'close'])('keeps one approval pending until %s', async (end) => {
  writeFileSync(join(context().cwd, 'file'), 'existing')
  let shown = false
  const prompts = new ClaudePromptRegistry()
  const controller = new AbortController()
  const { canUseTool } = buildClaudePermissionCallbacks({
    sessionId: 'test',
    prompts,
    fullAccessAt: () => true,
    emit: (event) => {
      if (event.type !== 'prompt') return
      shown = true
      const card = claudeApprovalItem(event.prompt)
      expect(card.options.map((option) => option.intent)).toEqual(['allow_once', 'reject_once'])
      const words = approvalWords({ ...card, detail: card.detail ?? undefined })
      expect(words.ask).toContain('删除')
      expect(words.detail).toBe('rm file')
      if (end === 'answer')
        event.prompt.settle({ behavior: 'allow', updatedInput: event.prompt.input })
    }
  })
  const result = claudeGuard('test', canUseTool, context)(
    hookEvent('Bash', { command: 'rm file' }),
    'x',
    { signal: controller.signal }
  )
  expect(shown).toBe(true)
  if (end === 'abort') controller.abort()
  if (end === 'close') for (const prompt of prompts.clear()) prompt.settle(null)
  expect(await result).toMatchObject({
    hookSpecificOutput: { permissionDecision: end === 'answer' ? 'allow' : 'deny' }
  })
})

it('routes interactive questions to the question card even in full access', async () => {
  const input = {
    questions: [{ question: 'Which?', options: [{ label: 'Pear' }, { label: 'Apple' }] }]
  }
  const { canUseTool } = buildClaudePermissionCallbacks({
    sessionId: 'test',
    prompts: new ClaudePromptRegistry(),
    fullAccessAt: () => true,
    emit: (event) => {
      if (event.type !== 'prompt') return
      const card = claudeQuestionItems({ sessionId: 'test', prompt: event.prompt })[0].body
      expect(card.question).toBe('Which?')
      event.prompt.settle(
        buildClaudePromptReply(event.prompt, {
          kind: 'answers',
          answers: [{ questionId: 'q1', optionIds: [card.options[0].id] }]
        })
      )
    }
  })
  const signal = new AbortController().signal
  const guard = claudeGuard('test', canUseTool, () => context('all'))
  expect(await guard(hookEvent('AskUserQuestion', input), 'q', { signal })).toMatchObject({
    hookSpecificOutput: { permissionDecision: 'ask' }
  })
  expect(
    await canUseTool('AskUserQuestion', input, { signal, toolUseID: 'q', requestId: 'q' })
  ).toMatchObject({ behavior: 'allow', updatedInput: { answers: { 'Which?': 'Pear' } } })
})
