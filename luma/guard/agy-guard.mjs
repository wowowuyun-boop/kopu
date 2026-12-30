// What Antigravity's hooks file runs: node agy-guard.mjs <luma folder>, with the call as JSON on stdin.
import { readFileSync } from 'node:fs'
import { checkAgyCall } from './agy-check.mjs'
import { standingOf } from './standing.mjs'

try {
  const sessionId = process.env.ORCA_AGENT_SESSION_ID ?? null
  const call = JSON.parse(readFileSync(0, 'utf8'))
  const answer = checkAgyCall(call, { folder: process.argv[2], sessionId, standing: await standingOf(sessionId) })
  if (answer) process.stdout.write(JSON.stringify(answer))
} catch (error) {
  // A check that breaks must not wave the call through: Antigravity itself would.
  process.stdout.write(JSON.stringify({ decision: 'force_ask', reason: `Luma 没能检查这一步：${error?.message ?? error}` }))
}
