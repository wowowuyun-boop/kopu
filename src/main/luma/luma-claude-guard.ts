import { randomUUID } from 'node:crypto'
import type { CanUseTool, HookCallback } from '@anthropic-ai/claude-agent-sdk'
import type { ClaudeStructuredSdkOptions } from '../claude/structured/launch/claude-structured-launch-types'
import { decideClaudeStep, type Context } from './luma-claude-step'
import { lumaFolder } from './luma-store'
import { lumaStanding } from './luma-standing'
import { noteAnswer } from './luma-given'

export function checkClaudeStep(name: string, args: Record<string, unknown>, context: Context) {
  const result = decideClaudeStep(name, args, context)
  return typeof result === 'string' ? result : 'ask'
}

export function claudeGuard(
  sessionId: string,
  ask: CanUseTool,
  context: () => {
    standing: Context['standing'] | null
    folder: string
    scratch?: string[]
  } = () => ({ standing: lumaStanding(sessionId), folder: lumaFolder() })
): HookCallback {
  return async (event, id, { signal }) => {
    let allowed = false
    try {
      if (event.hook_event_name !== 'PreToolUse' || signal.aborted) throw Error()
      const { tool_name: name, tool_input: input, cwd } = event
      const { standing, folder, scratch } = context()
      if (!standing || !name || !input || typeof input !== 'object' || Array.isArray(input))
        throw Error()
      // Claude needs the updated input carrying the person's answers, not just permission.
      if (!event.mcp_server && name === 'AskUserQuestion') {
        return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask' } }
      }
      const args = Object.fromEntries(Object.entries(input))
      const tool = event.mcp_server && !name.startsWith('mcp__') ? 'mcp__unknown__unknown' : name
      const toolUseID = id ?? event.tool_use_id
      const decision = decideClaudeStep(tool, args, {
        standing,
        sessionId,
        cwd,
        folder,
        scratch,
        id: toolUseID
      })
      if (typeof decision === 'string') {
        allowed = decision === 'allow'
      } else {
        const cancelled = Promise.withResolvers<null>()
        const cancel = () => cancelled.resolve(null)
        signal.addEventListener('abort', cancel, { once: true })
        try {
          const reply = await Promise.race([
            cancelled.promise,
            ask(tool, args, {
              signal,
              toolUseID,
              requestId: randomUUID(),
              title: decision.text,
              decisionReason: decision.text,
              description: decision.detail,
              suppressAlwaysAllowRule: true,
              agentID: event.agent_id
            })
          ])
          allowed = !signal.aborted && reply?.behavior === 'allow'
          if (reply && !signal.aborted && decision.kind === 'look' && decision.place) {
            noteAnswer(decision, allowed)
          }
        } finally {
          signal.removeEventListener('abort', cancel)
        }
      }
    } catch {
      allowed = false
    }
    return {
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: allowed && !signal.aborted ? 'allow' : 'deny'
      }
    }
  }
}

export function guardedClaudeOptions(
  options: ClaudeStructuredSdkOptions,
  guard: HookCallback
): ClaudeStructuredSdkOptions {
  return {
    ...options,
    settingSources: [],
    strictMcpConfig: true,
    plugins: [],
    additionalDirectories: [],
    settings: undefined,
    extraArgs: { 'replay-user-messages': null },
    permissionMode: 'default',
    allowDangerouslySkipPermissions: false,
    hooks: {
      // Seconds, below the signed 32-bit millisecond timer limit. Only cancellation ends the app's wait.
      PreToolUse: [{ hooks: [guard], timeout: 2_000_000, onFailure: 'block' }],
      PreSkillShellCommand: [{ hooks: [async () => ({ decision: 'block' })], onFailure: 'block' }]
    }
  }
}
