// What Codex runs before it looks at a picture: node codex-guard.mjs <luma folder>, with the call as JSON on stdin.
// Codex asks nobody about that tool, so sign-ins and Kopu's own data are refused here.
// Codex goes on when a hook breaks, so whatever goes wrong here has to end in a refusal.
import { readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { neverAllowed } from './never.mjs'
import { standingOf } from './standing.mjs'

const refuse = (reason) =>
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } }))

try {
  const { cwd, tool_input: input } = JSON.parse(readFileSync(0, 'utf8'))
  const path = input?.path
  const profile = dirname(process.argv[2])
  if (typeof path !== 'string' || !path || typeof cwd !== 'string') {
    refuse('没说清要看哪张图。')
  } else {
    const sessionId = process.env.ORCA_AGENT_SESSION_ID ?? null
    const standing = await standingOf(sessionId)
    const never = neverAllowed({ paths: [path], cwd, profile, standing })
    if (never) refuse(never)
  }
} catch (error) {
  refuse(`这一步没能检查清楚：${error?.message ?? error}`)
}
