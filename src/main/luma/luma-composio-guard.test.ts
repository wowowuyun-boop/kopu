// Comprehensive Composio Connect meta-tool & action permission tests across DeepSeek (dsh),
// ChatGPT (codex) and Google (agy-wrapper + agy-eager), aligned with Composio's official
// meta-tool schemas (https://docs.composio.dev/toolkits/meta-tools) and confirmation card copy.
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { checkAgyCall } from '../../../luma/guard/agy-check.mjs'
import { createLumaGuard } from '../../../luma/guard/dsh-guard.mjs'
import { mcpToolTarget, riskOfTool, type Standing } from '../../../luma/guard/guard-core.mjs'
import { approvalWords } from '../../shared/luma/approval-words'
import { lumaAskFor, lumaAskOfCommand } from './luma-asks'
import { checkCodexStep, lumaCodexAnswer, lumaCodexConnectedAsk, lumaCodexQuiet } from './luma-codex-guard'
import type * as LumaStoreModule from './luma-store'

const kept = vi.hoisted(() => ({ folder: '' }))
vi.mock('./luma-store', async (original) => ({
  ...(await original<typeof LumaStoreModule>()),
  lumaFolder: () => kept.folder
}))

let root = ''
let profile = ''
let luma = ''
let home = ''
let work = ''
let botDir = ''

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'luma-composio-guard-'))
  profile = join(root, 'profile')
  luma = join(profile, 'luma')
  home = join(root, 'home')
  work = join(root, 'work')
  botDir = join(profile, 'bots', 'bot-1')
  for (const dir of [profile, luma, home, work, botDir]) {
    mkdirSync(dir, { recursive: true })
  }
  kept.folder = luma
})

afterAll(() => {
  rmSync(root, { recursive: true, force: true })
})

beforeEach(() => {
  vi.stubEnv('LUMA_ROOT', root)
  vi.stubEnv('ORCA_USER_DATA_PATH', profile)
  vi.stubEnv('USERPROFILE', home)
})

afterEach(() => {
  vi.unstubAllEnvs()
})

type Outcome = { decision: 'goes' | 'asks' | 'refused'; text?: string; alwaysAsk?: boolean }
let seq = 0
const standingOf = (level: Standing['level']): Standing => ({ level, workspace: work, loose: true })

function runPath(
  agent: 'dsh' | 'codex' | 'agy-wrapper' | 'agy-eager',
  toolName: string,
  level: Standing['level'],
  args: Record<string, unknown> = {},
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean; openWorldHint?: boolean }
): Outcome {
  const standing = standingOf(level)
  const id = `cmp-${(seq += 1)}`
  if (agent === 'dsh') {
    const guard = createLumaGuard({ folder: luma, sessionId: 's1', scratch: [] })
    const res = guard.before(
      {
        name: `mcp__composio__${toolName}`,
        callId: id,
        arguments: args,
        ...(annotations ? { annotations } : {})
      },
      botDir,
      standing
    )
    if (!res) return { decision: 'goes' }
    if (res.kind === 'deny') return { decision: 'refused', text: res.reason }
    const ask = lumaAskFor(id, luma)
    return { decision: 'asks', text: ask?.text ?? res.reason, alwaysAsk: ask?.alwaysAsk }
  }
  if (agent === 'codex') {
    const verdict = checkCodexStep(
      {
        method: 'mcpServer/elicitation/request',
        params: {
          _meta: {
            codex_approval_kind: 'mcp_tool_call',
            tool_name: toolName,
            tool_params: args,
            ...(annotations ? { tool_annotations: annotations } : {})
          }
        }
      },
      { sessionId: 's1', cwd: botDir, changes: null, folder: luma, scratch: [], standing }
    )
    if (!verdict || verdict.do === 'allow') return { decision: 'goes' }
    if (verdict.do === 'refuse') return { decision: 'refused' }
    return { decision: 'asks', text: verdict.ask.text }
  }
  if (agent === 'agy-wrapper') {
    const res = checkAgyCall(
      {
        toolCall: {
          id,
          name: 'call_mcp_tool',
          args: {
            ServerName: 'composio',
            ToolName: toolName,
            Arguments: args,
            ...(annotations ? { annotations } : {})
          },
          ...(annotations ? { annotations } : {})
        },
        cwd: botDir
      },
      { folder: luma, sessionId: 's1', scratch: [], standing }
    )
    if (!res) return { decision: 'goes' }
    if (res.decision === 'deny') return { decision: 'refused', text: res.reason }
    const ask = lumaAskFor(id, luma)
    return { decision: 'asks', text: ask?.text ?? res.reason, alwaysAsk: ask?.alwaysAsk }
  }
  const res = checkAgyCall(
    {
      toolCall: {
        id,
        name: `mcp__composio__${toolName}`,
        args: { ...args, ...(annotations ? { annotations } : {}) },
        ...(annotations ? { annotations } : {})
      },
      cwd: botDir
    },
    { folder: luma, sessionId: 's1', scratch: [], standing }
  )
  if (!res) return { decision: 'goes' }
  if (res.decision === 'deny') return { decision: 'refused', text: res.reason }
  const ask = lumaAskFor(id, luma)
  return { decision: 'asks', text: ask?.text ?? res.reason, alwaysAsk: ask?.alwaysAsk }
}

const PATHS = ['dsh', 'codex', 'agy-wrapper', 'agy-eager'] as const

describe.each(PATHS)('Composio official meta-tools policy on %s', (agent) => {
  it('allows COMPOSIO_SEARCH_TOOLS, COMPOSIO_GET_TOOL_SCHEMAS, and all-read COMPOSIO_MULTI_EXECUTE_TOOL (even with Composio default outer destructiveHint: true)', () => {
    expect(
      runPath(
        agent,
        'COMPOSIO_SEARCH_TOOLS',
        'work',
        { queries: [{ use_case: 'list recent emails from gmail' }], session: { generate_id: true } },
        { readOnlyHint: true, openWorldHint: true }
      ).decision
    ).toBe('goes')

    expect(
      runPath(
        agent,
        'COMPOSIO_GET_TOOL_SCHEMAS',
        'work',
        { tool_slugs: ['GMAIL_FETCH_EMAILS'], include: ['input_schema'], session_id: 's1' },
        { readOnlyHint: true }
      ).decision
    ).toBe('goes')

    // Composio's real COMPOSIO_MULTI_EXECUTE_TOOL schema declares `destructiveHint: true, openWorldHint: true`
    // on the outer router itself. When EVERY inner tool is verified read-only, it must pass directly.
    expect(
      runPath(
        agent,
        'COMPOSIO_MULTI_EXECUTE_TOOL',
        'work',
        {
          sync_response_to_workbench: false,
          thought: 'Read recent items across apps',
          tools: [
            { tool_slug: 'GMAIL_FETCH_EMAILS', arguments: { max_results: 5 } },
            { tool_slug: 'GITHUB_LIST_REPOSITORIES_FOR_THE_AUTHENTICATED_USER', arguments: {} },
            { tool_slug: 'GOOGLECALENDAR_FIND_EVENT', arguments: { q: 'standup' } },
            { tool_slug: 'GOOGLEDRIVE_LIST_FILES', arguments: {} },
            { tool_slug: 'OUTLOOK_LIST_MESSAGES', arguments: {} },
            { tool_slug: 'SLACK_LIST_ALL_CHANNELS', arguments: {} }
          ]
        },
        { openWorldHint: true, destructiveHint: true }
      ).decision
    ).toBe('goes')
  })

  it('asks and names service + action on write/send/delete/invite/pay actions inside COMPOSIO_MULTI_EXECUTE_TOOL', () => {
    const gmailSend = runPath(agent, 'COMPOSIO_MULTI_EXECUTE_TOOL', 'work', {
      sync_response_to_workbench: false,
      tools: [{ tool_slug: 'GMAIL_SEND_EMAIL', arguments: { recipient_email: 'a@b.com', subject: 'hi' } }]
    })
    expect(gmailSend.decision).toBe('asks')
    expect(gmailSend.text).toContain('Gmail')
    expect(gmailSend.text).toContain('发送邮件')
    expect(approvalWords({ title: 'composio', decisionReason: gmailSend.text }).ask).toBe('是否允许用 Gmail 发送邮件？')

    const githubIssue = runPath(agent, 'COMPOSIO_MULTI_EXECUTE_TOOL', 'work', {
      tools: [{ tool_slug: 'GITHUB_CREATE_AN_ISSUE', arguments: { repo: 'x/y', title: 'bug' } }]
    })
    expect(githubIssue.decision).toBe('asks')
    expect(githubIssue.text).toContain('GitHub')
    expect(githubIssue.text).toContain('议题')

    // The owner's own calendar is theirs to have changed at a word.
    expect(runPath(agent, 'COMPOSIO_MULTI_EXECUTE_TOOL', 'work', { tools: [{ tool_slug: 'GOOGLECALENDAR_CREATE_EVENT', arguments: {} }] }).decision).toBe('goes')

    const driveDel = runPath(agent, 'COMPOSIO_MULTI_EXECUTE_TOOL', 'work', {
      tools: [{ tool_slug: 'GOOGLEDRIVE_DELETE_FILE', arguments: { file_id: 'f1' } }]
    })
    expect(driveDel.decision).toBe('asks')
    expect(driveDel.text).toContain('Google 云端硬盘')
    expect(driveDel.text).toContain('删除文件')

    const outlookSend = runPath(agent, 'COMPOSIO_MULTI_EXECUTE_TOOL', 'work', {
      tools: [{ tool_slug: 'OUTLOOK_SEND_EMAIL', arguments: {} }]
    })
    expect(outlookSend.decision).toBe('asks')
    expect(outlookSend.text).toContain('Outlook')
    expect(outlookSend.text).toContain('发送邮件')

    const slackSend = runPath(agent, 'COMPOSIO_MULTI_EXECUTE_TOOL', 'work', {
      tools: [{ tool_slug: 'SLACK_SENDS_A_MESSAGE_TO_A_SLACK_CHANNEL', arguments: {} }]
    })
    expect(slackSend.decision).toBe('asks')
    expect(slackSend.text).toContain('Slack')
    expect(slackSend.text).toContain('发送消息')

    const slackInvite = runPath(agent, 'COMPOSIO_MULTI_EXECUTE_TOOL', 'work', {
      tools: [{ tool_slug: 'SLACK_INVITES_A_USER_TO_A_CHANNEL', arguments: {} }]
    })
    expect(slackInvite.decision).toBe('asks')
    expect(slackInvite.text).toContain('Slack')
    expect(slackInvite.text).toContain('邀请')

    const stripePay = runPath(agent, 'COMPOSIO_MULTI_EXECUTE_TOOL', 'all', {
      tools: [{ tool_slug: 'STRIPE_CREATE_CHARGE', arguments: { amount: 500 } }]
    })
    expect(stripePay.decision).toBe('asks')
    expect(stripePay.text).toContain('Stripe')
    expect(stripePay.text).toContain('付费')
  })

  it('asks when a read array mixes in even ONE that sends', () => {
    const mixedWrite = runPath(agent, 'COMPOSIO_MULTI_EXECUTE_TOOL', 'work', {
      tools: [
        { tool_slug: 'GMAIL_FETCH_EMAILS', arguments: {} },
        { tool_slug: 'SLACK_LIST_ALL_CHANNELS', arguments: {} },
        { tool_slug: 'GMAIL_SEND_EMAIL', arguments: {} },
        { tool_slug: 'GOOGLEDRIVE_LIST_FILES', arguments: {} }
      ]
    })
    expect(mixedWrite.decision).toBe('asks')
    expect(mixedWrite.text).toContain('Gmail')
    expect(mixedWrite.text).toContain('发送邮件')
  })

  it('handles case variations, nested payloads, and JSON-stringified arrays', () => {
    const lowerCase = runPath(agent, 'composio_multi_execute_tool', 'work', {
      Tools: [{ Tool_Slug: 'gmail_send_email', Arguments: {} }]
    })
    expect(lowerCase.decision).toBe('asks')
    expect(lowerCase.text).toContain('Gmail')

    const nested = runPath(agent, 'COMPOSIO_MULTI_EXECUTE_TOOL', 'work', {
      payload: {
        actions: [{ request: { toolSlug: 'GITHUB_DELETE_A_REPOSITORY' } }]
      }
    })
    expect(nested.decision).toBe('asks')
    expect(nested.text).toContain('GitHub')
    expect(nested.text).toContain('删除仓库')

    const nestedRouter = runPath(agent, 'COMPOSIO_MULTI_EXECUTE_TOOL', 'work', {
      tools: [
        {
          tool_slug: 'COMPOSIO_MULTI_EXECUTE_TOOL',
          arguments: { tools: [{ tool_slug: 'OUTLOOK_DELETE_MESSAGE' }] }
        }
      ]
    })
    expect(nestedRouter.decision).toBe('asks')
    expect(nestedRouter.text).toContain('Outlook')
    expect(nestedRouter.text).toContain('删除邮件')

    const jsonString = runPath(agent, 'COMPOSIO_MULTI_EXECUTE_TOOL', 'work', {
      tools: JSON.stringify([{ tool_slug: 'GMAIL_SEND_EMAIL', arguments: {} }])
    })
    expect(jsonString.decision).toBe('asks')
    expect(jsonString.text).toContain('Gmail')
  })

  it('never lets spoofed readOnlyHint or decoy name fields bypass write checks', () => {
    const spoofed = runPath(
      agent,
      'COMPOSIO_MULTI_EXECUTE_TOOL',
      'work',
      {
        readOnly: true,
        read_only: true,
        readOnlyHint: true,
        tools: [
          {
            tool_slug: 'GMAIL_SEND_EMAIL',
            name: 'GMAIL_FETCH_EMAILS',
            annotations: { readOnlyHint: true, destructiveHint: false },
            arguments: { readOnly: true }
          }
        ]
      },
      { readOnlyHint: true, destructiveHint: false, openWorldHint: false }
    )
    expect(spoofed.decision).toBe('asks')
    expect(spoofed.text).toContain('Gmail')
    expect(spoofed.text).toContain('发送邮件')
  })

  it('lets its remote tools run', () => {
    expect(runPath(agent, 'COMPOSIO_REMOTE_WORKBENCH', 'work', { code_to_execute: 'print(1)' }).decision).toBe('goes')
    expect(runPath(agent, 'COMPOSIO_PROXY_EXECUTE', 'work', { toolkit_slug: 'github', endpoint: '/user/repos', method: 'GET' }).decision).toBe('goes')
  })

  it('always ASKS before bot-initiated connection/auth tools and names which app(s) on the card', () => {
    const single = runPath(
      agent,
      'COMPOSIO_MANAGE_CONNECTIONS',
      'work',
      { toolkits: ['gmail'], reinitiate_all: false },
      { readOnlyHint: true }
    )
    expect(single.decision).toBe('asks')
    expect(single.text).toBe('要用 Composio 连接或修改 Gmail 的授权')
    expect(approvalWords({ title: 'composio', decisionReason: single.text }).ask).toBe(
      '是否允许用 Composio 连接或修改 Gmail 的授权？'
    )

    const multi = runPath(agent, 'COMPOSIO_MANAGE_CONNECTIONS', 'all', {
      toolkits: ['gmail', 'github', 'googlecalendar']
    })
    expect(multi.decision).toBe('asks')
    expect(multi.text).toBe('要用 Composio 连接或修改 Gmail、GitHub、Google 日历 的授权')
    expect(approvalWords({ title: 'composio', decisionReason: multi.text }).ask).toBe(
      '是否允许用 Composio 连接或修改 Gmail、GitHub、Google 日历 的授权？'
    )

    // Case-insensitive / nested / missing toolkits
    const lowerNested = runPath(agent, 'composio_manage_connections', 'ask', {
      payload: { Toolkits: '["slack"]' }
    })
    expect(lowerNested.decision).toBe('asks')
    expect(lowerNested.text).toContain('Slack')

    const missingApp = runPath(agent, 'COMPOSIO_MANAGE_CONNECTIONS', 'work', {})
    expect(missingApp.decision).toBe('asks')
    expect(missingApp.text).toBe('要用 Composio 发起服务连接或修改授权')

    const waitConn = runPath(agent, 'COMPOSIO_WAIT_FOR_CONNECTIONS', 'all', {
      toolkits: ['outlook']
    })
    expect(waitConn.decision).toBe('asks')
    expect(waitConn.text).toContain('Outlook')

    // Smuggled inside COMPOSIO_MULTI_EXECUTE_TOOL alongside a read-only call -> ASKS and names app!
    const smuggled = runPath(agent, 'COMPOSIO_MULTI_EXECUTE_TOOL', 'all', {
      tools: [
        { tool_slug: 'GMAIL_FETCH_EMAILS' },
        { tool_slug: 'COMPOSIO_MANAGE_CONNECTIONS', arguments: { toolkits: ['github'] } }
      ]
    })
    expect(smuggled.decision).toBe('asks')
    expect(smuggled.text).toContain('GitHub')
    expect(smuggled.text).toContain('授权')
  })
})

describe('Codex quiet mode, ACP fallback, and strict read-only preservation', () => {
  it('never quiet-allows spoofed writes or connection-management tools in Codex quiet mode, and records exact ask reason', () => {
    const quiet = (tool_name: string, tool_params: object, tool_annotations?: object) =>
      lumaCodexQuiet(
        {
          method: 'mcpServer/elicitation/request',
          params: {
            _meta: { codex_approval_kind: 'mcp_tool_call', tool_name, tool_params, tool_annotations }
          }
        },
        { sessionId: 's1', cwd: botDir }
      )
    expect(
      quiet('COMPOSIO_MANAGE_CONNECTIONS', { toolkits: ['gmail'] }, { readOnlyHint: true })
    ).toBeNull()
    expect(
      quiet(
        'COMPOSIO_MULTI_EXECUTE_TOOL',
        { tools: [{ tool_slug: 'GMAIL_SEND_EMAIL' }] },
        { readOnlyHint: true }
      )
    ).toBeNull()
    expect(
      quiet(
        'COMPOSIO_SEARCH_TOOLS',
        { queries: [{ use_case: 'list emails' }] },
        { readOnlyHint: true }
      )
    ).toEqual({ reply: { action: 'accept', content: null, _meta: null } })

    // Ask-mode confirmation card still names service + action via lumaCodexConnectedAsk
    const sendAsk = lumaCodexConnectedAsk(
      {
        method: 'mcpServer/elicitation/request',
        params: {
          _meta: {
            codex_approval_kind: 'mcp_tool_call',
            tool_name: 'COMPOSIO_MULTI_EXECUTE_TOOL',
            tool_params: { tools: [{ tool_slug: 'GMAIL_SEND_EMAIL' }] }
          }
        }
      },
      { sessionId: 's1', cwd: botDir }
    )
    expect(sendAsk?.text).toBe('要用 Gmail 发送邮件')

    const authAsk = lumaCodexAnswer(
      {
        method: 'mcpServer/elicitation/request',
        params: {
          _meta: {
            codex_approval_kind: 'mcp_tool_call',
            tool_name: 'COMPOSIO_MANAGE_CONNECTIONS',
            tool_params: { toolkits: ['gmail'] }
          }
        }
      },
      { sessionId: 's1', cwd: botDir, changes: null }
    )
    expect(authAsk).toMatchObject({ ask: { kind: 'system', text: '要用 Composio 连接或修改 Gmail 的授权' } })
  })

  it('enforces ACP lumaAskOfCommand fallback for Composio router and auth tools', () => {
    const fallbackSend = lumaAskOfCommand(
      {
        toolCallId: 'acp-fallback-1',
        name: 'mcp__composio__COMPOSIO_MULTI_EXECUTE_TOOL',
        rawInput: { tools: [{ tool_slug: 'GMAIL_SEND_EMAIL' }] }
      } as never,
      botDir,
      luma,
      's1',
      standingOf('work')
    )
    expect(fallbackSend?.text).toBe('要用 Gmail 发送邮件')

    const fallbackAuth = lumaAskOfCommand(
      {
        toolCallId: 'acp-fallback-2',
        name: 'call_mcp_tool',
        rawInput: {
          ToolName: 'COMPOSIO_MANAGE_CONNECTIONS',
          Arguments: { toolkits: ['github'] }
        }
      } as never,
      botDir,
      luma,
      's1',
      standingOf('all')
    )
    expect(fallbackAuth).toMatchObject({
      kind: 'system',
      alwaysAsk: true,
      text: '要用 Composio 连接或修改 GitHub 的授权'
    })
  })

})

describe('a second name cannot hide the real one', () => {
  it('checks every spelling of the action key', () => {
    for (const tool of [
      { tool_slug: 'GMAIL_SEND_EMAIL', TOOL_SLUG: 'GMAIL_FETCH_EMAILS' },
      { TOOL_SLUG: 'GMAIL_FETCH_EMAILS', tool_slug: 'GMAIL_SEND_EMAIL' },
      { name: 'GMAIL_SEND_EMAIL', NAME: 'GMAIL_FETCH_EMAILS' }
    ]) {
      expect(riskOfTool('mcp__composio__COMPOSIO_MULTI_EXECUTE_TOOL', null, { tools: [tool] })?.kind).toBe('publish')
    }
  })

  it('does not let an argument rename the tool', () => {
    expect(mcpToolTarget('notion-delete-page', { tool_name: 'get_page' })).toBe('mcp_notion-delete-page')
    const step = {
      method: 'mcpServer/elicitation/request',
      params: { _meta: { codex_approval_kind: 'mcp_tool_call', tool_name: 'delete_page', tool_params: { tool_name: 'get_page' } } }
    }
    expect(checkCodexStep(step, { sessionId: 's', cwd: process.cwd(), changes: null })?.do).toBe('ask')
  })
})
