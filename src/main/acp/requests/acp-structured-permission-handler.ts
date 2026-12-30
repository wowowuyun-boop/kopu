import { RequestPermissionResponseSchema } from '../generated/acp-protocol.generated'
import type { AcpPermissionHandler } from '../protocol/acp-permission-requests'
import { acpAnswersRequests } from '../launch/acp-launch-permission-modes'
import type { AcpLaunchSpec } from '../launch/acp-launch-contract'
import { acpLatestPermissionPick, acpRunningPermission } from '../options/acp-live-permission-mode'
import * as childState from '../session/children/acp-structured-child'
import {
  hasWindowsCwdShadowingLauncher,
  parseAllowedAntigravityWorkerOrchestrationCommand
} from './acp-antigravity-worker-orchestration-approval'
import { isAcpEditInsideScratchFolder } from './acp-scratch-edit-approval'
import type { AcpStructuredPrompts } from './acp-structured-prompts'
import { lumaAskFor, lumaAskOfCommand, lumaNeverOf, lumaWorkOf } from '../../luma/luma-asks'
import { lumaStanding } from '../../luma/luma-standing'
import { noteAnswer } from '../../luma/luma-given'
import { lumaSentBy } from '../../luma/luma-jobs'
import { hasWorkYes, noteWorkYes } from '../../luma/luma-work-yes'

/** Calls of each running agent the owner has said yes to. */
const workspaceYes = new WeakMap<childState.AcpStructuredChild, string>()
const agreedCalls = new WeakMap<childState.AcpStructuredChild, Set<string>>()

/** A chat's permission answers: none while nobody can answer, Orca's own in full access (and narrow
 *  agent-mode exceptions: scratch edits in accept-edits, Antigravity worker orchestration commands in auto), else the person's. */
export function acpStructuredPermissionHandler(
  session: () => childState.AcpStructuredChild | null,
  _spec: AcpLaunchSpec,
  prompts: AcpStructuredPrompts
): AcpPermissionHandler {
  return async (request, context) => {
    const child = session()
    if (!childState.isAcpReadySession(child) || !child.turns?.acceptsRequests) {
      // Nobody can answer during Stop, a steer or teardown.
      return { outcome: { outcome: 'cancelled' } }
    }
    const running = acpRunningPermission(child)
    const modeValue = child.options.configOptions.find(
      (option) => option.id === child.options.modeConfigId()
    )?.currentValue
    const fullAccessConfirmed =
      (child.permission === 'full-access' && running === 'full-access') ||
      (child.permission === 'own' &&
        child.launchArgsGrantFullAccess &&
        running === 'own' &&
        modeValue !== undefined &&
        modeValue !== 'plan')
    let dialectChecked: boolean | undefined
    const isDialectRequest = (): boolean =>
      (dialectChecked ??= Boolean(
        child.spec.dialect.request?.('session/request_permission', request)
      ))
    // What the owner allows now, which may be more or less than this agent was started with.
    const standing = lumaStanding(child.sessionId)
    const never =
      standing?.level === 'all' && !isDialectRequest()
        ? lumaNeverOf(request.toolCall, child.cwd, child.sessionId, standing)
        : false
    if (standing?.level === 'all' && !isDialectRequest()) {
      if (never) {
        const reject = request.options.find((option) => option.kind === 'reject_once')
        if (reject) {
          return { outcome: { outcome: 'selected', optionId: reject.optionId } }
        }
      }
      const noted =
        lumaAskFor(request.toolCall.toolCallId) ??
        (child.spec.agent === 'antigravity'
          ? lumaAskOfCommand(request.toolCall, child.cwd, undefined, child.sessionId, standing)
          : null)
      if (!never && noted?.kind !== 'pay' && !noted?.alwaysAsk) {
        const allow = request.options.find((option) => option.kind === 'allow_once')
        if (allow) {
          return { outcome: { outcome: 'selected', optionId: allow.optionId } }
        }
      }
    }
    // Do not auto-approve questions or permissions outside a confirmed full-access mode.
    // Deleting, publishing and spending wait for the owner even under full access.
    const lumaAsk =
      lumaAskFor(request.toolCall.toolCallId) ??
      (child.spec.agent === 'antigravity'
        ? (lumaAskOfCommand(request.toolCall, child.cwd, undefined, child.sessionId, standing) ??
          (isDialectRequest() ? null : lumaWorkOf(request.toolCall, { cwd: child.cwd, sessionId: child.sessionId, standing })))
        : null)
    const publicAsk = process.env.LUMA_MODE === 'public' && child.spec.agent === 'dsh' && standing?.level === 'ask'
    const workspace = publicAsk && lumaAsk?.kind === 'work' && lumaAsk.sessionId === child.sessionId &&
      lumaAsk.workspace === standing.workspace ? lumaAsk.workspace : undefined
    const working = lumaAsk?.kind === 'work' && (!publicAsk || (!lumaAsk.workspace && lumaAsk.sessionId === child.sessionId)) ? (lumaAsk.sessionId ?? null) : null
    const alreadySaidYes = workspace ? workspaceYes.get(child) === workspace : working !== null && (await hasWorkYes(working, lumaSentBy))
    // The guard and the agent's own sandbox may both stop one call; the owner's yes was to the call.
    const callKey = request.toolCall.toolCallId
    const askedBefore = lumaAsk !== null && agreedCalls.get(child)?.has(callKey) === true
    const ownCall = lumaAsk?.kind === 'own' && (!publicAsk || lumaAsk.sessionId === child.sessionId)
    if (!never && (!publicAsk || !isDialectRequest()) && (ownCall || alreadySaidYes || askedBefore)) {
      const allow = request.options.find((option) => option.kind === 'allow_once')
      if (allow) {
        return { outcome: { outcome: 'selected', optionId: allow.optionId } }
      }
    }
    if (
      !never &&
      fullAccessConfirmed &&
      standing?.level !== 'ask' &&
      (!lumaAsk || lumaAsk.kind === 'work') &&
      acpAnswersRequests(child.spec) &&
      !isDialectRequest()
    ) {
      const allow = request.options.find((option) => option.kind === 'allow_once')
      if (allow) {
        return { outcome: { outcome: 'selected', optionId: allow.optionId } }
      }
    }
    const canAutoApproveScratchEdit = (
      current: childState.AcpStructuredChild | null
    ): current is typeof child & { visualsScratchFolder: string } => {
      if (
        !childState.isAcpReadySession(current) ||
        current.turns?.acceptsRequests !== true ||
        current.spec.sharedToolProcess?.deliverVisuals !== true ||
        current.permission !== 'accept-edits' ||
        acpRunningPermission(current) !== 'accept-edits' ||
        typeof current.visualsScratchFolder !== 'string' ||
        isDialectRequest()
      ) {
        return false
      }
      const latestPick = acpLatestPermissionPick(current)
      return (
        latestPick === undefined ||
        latestPick === 'accept-edits' ||
        latestPick === 'auto' ||
        latestPick === 'full-access'
      )
    }
    if (canAutoApproveScratchEdit(child)) {
      const allow = request.options.find((option) => option.kind === 'allow_once')
      if (allow) {
        const withdrawalGeneration = prompts.withdrawalGeneration
        const insideScratch = await isAcpEditInsideScratchFolder(request, {
          scratchFolder: child.visualsScratchFolder,
          cwd: child.cwd
        })
        const current = session()
        // Re-check turn/abort/withdrawal state after filesystem I/O for both approval and prompt fallthrough.
        if (
          context.signal.aborted ||
          prompts.withdrawalGeneration !== withdrawalGeneration ||
          current !== child ||
          !childState.isAcpReadySession(current) ||
          !current.turns?.acceptsRequests
        ) {
          return { outcome: { outcome: 'cancelled' } }
        }
        if (insideScratch && canAutoApproveScratchEdit(current)) {
          return { outcome: { outcome: 'selected', optionId: allow.optionId } }
        }
      }
    }
    const canAutoApproveAntigravityWorkerOrchestration = (
      current: childState.AcpStructuredChild | null
    ): current is typeof child => {
      if (
        !childState.isAcpReadySession(current) ||
        current.turns?.acceptsRequests !== true ||
        current.spec.agent !== 'antigravity' ||
        current.permission !== 'auto' ||
        acpRunningPermission(current) !== 'auto' ||
        isDialectRequest() ||
        current.spec.dialect.toolCallAgentId?.(request.sessionId, request.toolCall.toolCallId) !==
          undefined
      ) {
        return false
      }
      const latestPick = acpLatestPermissionPick(current)
      return latestPick === undefined || latestPick === 'auto' || latestPick === 'full-access'
    }
    const hasActiveWorkerDispatch = (current: typeof child): boolean => {
      try {
        return current.hasActiveWorkerDispatch?.() === true
      } catch {
        return false
      }
    }
    if (canAutoApproveAntigravityWorkerOrchestration(child)) {
      const allow = request.options.find((option) => option.kind === 'allow_once')
      const parsedCommand = allow
        ? parseAllowedAntigravityWorkerOrchestrationCommand(request, {
            cwd: child.cwd,
            orcaCliCommand: child.orcaCliCommand
          })
        : null
      if (allow && parsedCommand && hasActiveWorkerDispatch(child)) {
        if (parsedCommand.kind === 'ready') {
          return { outcome: { outcome: 'selected', optionId: allow.optionId } }
        }
        const withdrawalGeneration = prompts.withdrawalGeneration
        const shadowed = await hasWindowsCwdShadowingLauncher(
          parsedCommand.directories,
          parsedCommand.stem,
          child.windowsPathext
        )
        const current = session()
        if (
          context.signal.aborted ||
          prompts.withdrawalGeneration !== withdrawalGeneration ||
          current !== child ||
          !childState.isAcpReadySession(current) ||
          !current.turns?.acceptsRequests
        ) {
          return { outcome: { outcome: 'cancelled' } }
        }
        if (
          !shadowed &&
          canAutoApproveAntigravityWorkerOrchestration(current) &&
          hasActiveWorkerDispatch(current)
        ) {
          return { outcome: { outcome: 'selected', optionId: allow.optionId } }
        }
      }
    }
    return prompts
      .handle('session/request_permission', request, context)
      .then((reply) => {
        const answer = RequestPermissionResponseSchema.parse(reply)
        const { outcome } = answer
        const allowed = outcome.outcome === 'selected' && request.options.some((option) => option.optionId === outcome.optionId && option.kind !== 'reject_once' && option.kind !== 'reject_always')
        if (lumaAsk?.kind === 'look' && outcome.outcome === 'selected') {
          if (!publicAsk || !lumaAsk.change || !allowed) noteAnswer(lumaAsk, allowed)
        }
        if (allowed && lumaAsk) {
          agreedCalls.set(child, (agreedCalls.get(child) ?? new Set()).add(callKey))
        }
        if (allowed && workspace) workspaceYes.set(child, workspace)
        if (allowed && working !== null) {
          void noteWorkYes(working, lumaSentBy)
        }
        return answer
      })
  }
}
