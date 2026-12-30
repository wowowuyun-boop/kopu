// 一段聊天。会话、发送、附件、停止都用上游的钩子，这里只决定画什么。
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useBotChatOwner } from '@/components/bots/use-bot-chat-identity'
import { useNativeChatStructuredSessionController } from '@/components/native-chat/use-native-chat-structured-session-controller'
import { useNativeChatProvisionalLaunch } from '@/components/native-chat/host-access/use-native-chat-provisional-launch'
import { useNativeChatHostOutage } from '@/components/native-chat/host-access/use-native-chat-host-outage'
import { useNativeChatHostSendGate } from '@/components/native-chat/host-access/use-native-chat-host-send-gate'
import { useNativeChatInstallSlot } from '@/components/native-chat/host-access/NativeChatInstallSlot'
import { useNativeChatPaneFork } from '@/components/native-chat/messages/actions/use-native-chat-fork'
import { useNativeChatComposerError } from '@/components/native-chat/composer/controls/use-native-chat-composer-notice'
import { useNativeChatStructuredComposerTransport } from '@/components/native-chat/composer/submit/use-native-chat-structured-composer-transport'
import { fileReferenceContent } from '@/components/native-chat/composer/editor/native-chat-prompt-document'
import { NativeChatComposerModelContext } from '@/components/native-chat/native-chat-room-context'
import { NativeChatComposer } from '@/components/native-chat/composer/NativeChatComposer'
import { appendToNativeChatComposerDraft } from '@/components/native-chat/drafts/native-chat-composer-draft-store'
import { formatNativeChatFileReference } from '../../../../shared/native-chat/input/composer/agent-image-paste'
import { structuredAgentSessionDraftScopeKey } from '@/components/native-chat/drafts/native-chat-draft-scope'
import type { CommentMarkdownLinkClickHandler } from '@/components/comment-markdown/comment-markdown-element-renderers'
import { NativeChatLinkProviders } from '@/components/native-chat/links/actions/NativeChatLinkProviders'
import { NativeChatMarkdownImageOwnerContext } from '@/components/native-chat/media/images/native-chat-markdown-image-owner'
import { useNativeChatBotHome } from '@/components/native-chat/NativeChatBotHomeScope'
import { useStructuredNativeChatSubmitReveal } from '@/components/native-chat/pane/actions/use-structured-native-chat-submit-reveal'
import { useStructuredPromptResponseHold } from '@/components/native-chat/prompts/use-structured-prompt-response-hold'
import { useStructuredAgentSessionDeliveryNotices } from '@/components/native-chat/session/structured/delivery/use-structured-agent-session-delivery-notices'
import { useStructuredChatLiveSession } from '@/components/native-chat/session/structured/use-structured-chat-live-session'
import {
  selectNativeChatViewState,
  structuredChatHistoryPhase
} from '@/components/native-chat/session/status/native-chat-view-state'
import type { NativeChatStructuredViewProps } from '@/components/native-chat/native-chat-view-types'
import { useNativeChatSurface } from '@/components/native-chat/use-native-chat-surface'
import { callStructuredAgentSession } from '@/runtime/native-chat/requests/structured-agent-session-call'
import { structuredAgentLabel } from '@/lib/agent-session/launch/structured-agent-session-launch-label'
import type { Bot } from '../../../../shared/bot-types'
import type { LumaCardPicked, LumaLimit } from '../../../../shared/luma/views'
import type { LumaJob } from '../../../../shared/luma/luma-contract'
import type { NativeChatMessage } from '../../../../shared/native-chat/native-chat-types'
import { lumaJobs, readBotCard, useLumaChatFiles, useLumaExchanges, useLumaJobFeed, useLumaStatus } from '../backend/luma-calls'
import { lumaError } from '../bots/bot-actions'
import { BoxModel } from '../bots/BoxModel'
import { useNativeChatHarnessSwitch } from '@/components/native-chat/session/options/structured/use-native-chat-harness-switch'
import { isBotAgent } from '../../../../shared/bot-types'
import { agentJournalSubmissionKey } from '../../../../shared/agent-session/journal/agent-session-journal-item-key'
import { readWholeAgentSessionFailureFact } from '../../../../shared/agent-session/failures/agent-session-failure'
import { LumaPicture } from '../bots/LumaAvatar'
import { useLumaPic, type LumaPic } from '../cub/use-faces'
import { refreshMade } from '../state/made-files'
import { LumaIcon } from '../icons'
import { useTalking } from '../state/talking'
import { notifyLumaPurpose, openLumaPanel } from '../state/panel'
import { showLumaPage } from '../state/view'
import { routeNativeChatHref } from '../../../../shared/native-chat/file-access/native-chat-href-routing'
import { registerBox } from '../open/composer-box'
import { openLumaFile, openLumaWeb, openOutside, placeOf } from '../open/open-actions'
import { LumaPlaceContext } from '../open/place-context'
import { lumaRows, type LumaAgain } from './chat-rows'
import { lumaFilePath } from './LumaFileCard'
import { doingWords } from './doing-words'
import { LumaPrompt, useLumaPromptStep, type LumaSaid } from './LumaAsk'
import { LumaCardsContext } from './cards/cards-context'
import { placeDecided, sentAndBegun } from './cards/card-rules'
import { changeCard, isGoing, noteDecided, pickOnCard, useChatCards } from './cards/card-store'
import { useLeavingPrompt } from './cards/use-leaving-prompt'
import { splitCards } from '../../../../shared/luma/cards/card-text'
import { placeFiles } from './file-places'
import { placeExchanges } from './exchange-places'
import { placeJobs } from './job-places'
import { LumaLimitContext, type LumaLimitDesk } from './LumaLimitCard'
import { LumaTranscript } from './LumaTranscript'
import { greeted, greets } from '../welcome/greeting'
import { ModelCard, useModelNeed } from '../welcome/ModelCard'
import { LumaBlank } from './LumaBlank'
import { LumaCaret } from './LumaCaret'
import { PlaceLine } from '../place/PlaceLine'
import { Doing, spokenSoFar, useTellTalking } from './LumaDoing'
import { waitingRows, type LumaWaiting } from './waiting-rows'
import { LumaRunningSteps } from './LumaSteps'
import { planPlace, runningTurn, stepLines } from './step-words'
import { placeTook } from './took-rows'
import { NATIVE_CHAT_COMPACTING_ACTIVITY } from '../../../../shared/native-chat/transcript/turns/native-chat-turn-status'

export function LumaChatSession({
  bot,
  folder,
  ...props
}: Omit<NativeChatStructuredViewProps, 'mode'> & {
  bot: Bot
  folder: string | null
}): React.JSX.Element {
  const { ownerWorktreeId } = useBotChatOwner(props)
  const launch = useNativeChatProvisionalLaunch(ownerWorktreeId, props.sessionId)
  const { hostExecution, paneKey, composerRef, questionAnswerInputRef, focusComposer, controller } =
    useNativeChatStructuredSessionController(props, launch)
  const agent = hostExecution.agent ?? props.agent
  const pane = agent === props.agent ? props : { ...props, agent }
  const images = useContext(NativeChatMarkdownImageOwnerContext)
  const files = images?.fileLinkContext ?? null
  const phase = structuredChatHistoryPhase(launch, controller)
  const outage = useNativeChatHostOutage(props.target)
  const { composerError, reportComposerError } = useNativeChatComposerError(
    controller.commandRefusalCauses,
    props.sessionId,
    undefined
  )
  const session = useStructuredChatLiveSession(
    controller,
    phase,
    props.sessionId,
    agent,
    outage === null
  )
  const gate = useNativeChatHostSendGate(props.target, agent, outage)
  const submits = useStructuredNativeChatSubmitReveal(
    controller,
    launch.retry,
    gate.sendBlockedReason !== null,
    focusComposer
  )
  const toEnd = useRef<(() => void) | null>(null)
  const reveal = useMemo(
    () => ({
      revealLatest: () => toEnd.current?.(),
      captureRevealLatest: () => () => toEnd.current?.()
    }),
    []
  )
  const notices = useStructuredAgentSessionDeliveryNotices({
    ...controller,
    agentName: structuredAgentLabel(agent)
  })
  const view = selectNativeChatViewState(session, { readRetries: true })
  const active = hostExecution.phase === 'ready' || controller.turnId !== null
  const switcher = useNativeChatHarnessSwitch({
    sessionId: props.sessionId,
    target: props.target,
    activeAgent: agent,
    fence: controller.fence,
    stagedTargetSelection: hostExecution.stagedTargetSelection,
    worktreeId: ownerWorktreeId ?? undefined,
    transportEnabled: launch.transportEnabled,
    queuedCards: submits.queuedMessages.cards
  })
  const install = useNativeChatInstallSlot(pane, 'strip', active, switcher)
  const forks = useNativeChatPaneFork(pane, controller, ownerWorktreeId)
  const transport = useNativeChatStructuredComposerTransport({
    props: pane,
    controller,
    forks,
    sendThroughLaunch: launch.sendThroughLaunch,
    starting: launch.starting,
    transportEnabled: launch.transportEnabled,
    worktreeId: ownerWorktreeId ?? undefined,
    optionPickerRequest: null,
    setOptionPickerRequest: () => {},
    harnessSwitch: switcher,
    onError: reportComposerError,
    reveal,
    sendBlockedReason: gate.sendBlockedReason ?? install.sendBlockedReason
  })
  const home = ownerWorktreeId ? { worktreeId: ownerWorktreeId, target: props.target } : null
  const { stopControls } = useNativeChatBotHome(session, controller, transport, home, hostExecution)
  const prompt = controller.prompts[0] ?? null
  const surface = useNativeChatSurface({
    tabId: props.tabId,
    sessionId: props.sessionId,
    isVisible: props.isVisible,
    isFocusedGroup: props.isFocusedGroup,
    composerRef,
    questionAnswerInputRef,
    transcriptRef: submits.messageListRef,
    fileLinkContext: files,
    composerReady: prompt === null,
    conversationShown: view.kind === 'ready'
  })

  const { hostId, folderWorkspaceId, id: botId } = bot
  const place = useMemo(
    () => placeOf({ hostId, folderWorkspaceId, id: botId }),
    [hostId, folderWorkspaceId, botId]
  )
  const onLinkClick = useCallback<CommentMarkdownLinkClickHandler>(
    (event, href) => {
      event.preventDefault()
      const route = routeNativeChatHref(href)
      if (route.kind === 'file') {
        const path = lumaFilePath(route.pathText, folder)
        if (path) {
          openLumaFile(place, path)
        }
      } else if (route.kind === 'web') {
        // Ctrl is the usual way to ask for the browser outside.
        if (event.ctrlKey || event.metaKey || !/^https?:/i.test(route.url)) {
          openOutside(route.url)
        } else {
          openLumaWeb(place, route.url)
        }
      }
    },
    [place, folder]
  )
  const { sessionId } = props
  const takesPictures = transport.acceptsImages !== false
  useEffect(
    () =>
      registerBox(place.home, {
        attach: (paths) =>
          void appendToNativeChatComposerDraft(
            structuredAgentSessionDraftScopeKey(sessionId),
            takesPictures
              ? { text: '', images: paths.map((path) => ({ id: crypto.randomUUID(), path })) }
              : {
                  text: `${paths.map(formatNativeChatFileReference).join(' ')} `,
                  document: {
                    type: 'doc',
                    content: [
                      {
                        type: 'paragraph',
                        content: paths.flatMap((path) => [
                          fileReferenceContent(path),
                          { type: 'text', text: ' ' }
                        ])
                      }
                    ]
                  }
                }
          ),
        focus: () => void composerRef.current?.focus({ caretAtEnd: true })
      }),
    [place, composerRef, sessionId, takesPictures]
  )

  const held = useStructuredPromptResponseHold(controller.respond)
  /** The question just answered here, folding into its line. */
  const [answered, setAnswered] = useState<(LumaSaid & { item: string }) | null>(null)
  const respond = useCallback(
    (response: Parameters<typeof held.respond>[1], said: LumaSaid) => {
      if (prompt && !controller.awaitingPromptAuthority) {
        toEnd.current?.()
        const { itemId } = prompt
        setAnswered({ item: itemId, ...said })
        held.respond(prompt, response).then(
          (result) => {
            if (result === null) {
              setAnswered(null)
            } else {
              noteDecided(sessionId, itemId, said.line, said.yes)
            }
          },
          () => setAnswered(null)
        )
      }
    },
    [controller.awaitingPromptAuthority, held, prompt, sessionId]
  )
  const marks = useChatCards(props.target, sessionId)
  const leaving = useLeavingPrompt(prompt, answered, marks?.decided ?? null)
  const leavingId = leaving?.prompt.itemId ?? null
  const step = useLumaPromptStep(prompt, respond)
  const { value: jobFeed } = useLumaJobFeed(props.target, props.sessionId)
  const { value: asks } = useLumaExchanges(props.target, props.sessionId)
  const { value: made } = useLumaChatFiles(props.target, props.sessionId)
  // Keep shared madeFiles (Assets & 「动态」) immediately in sync when a newly registered deliverable arrives in this chat.
  const chatFilesBaselineRef = useRef<{ sessionId: string; sig: string } | null>(null)
  useEffect(() => {
    if (!made) return
    const sig = made.files.map((f) => `${f.at}:${f.path}`).join('\n')
    const prev = chatFilesBaselineRef.current
    if (!prev || prev.sessionId !== props.sessionId) {
      chatFilesBaselineRef.current = { sessionId: props.sessionId, sig }
      return
    }
    if (sig !== prev.sig) {
      chatFilesBaselineRef.current = { sessionId: props.sessionId, sig }
      void refreshMade()
    }
  }, [made, props.sessionId])
  const settling = useJustStopped(controller.isWorking)
  // A Bot may have changed its own duty in this reply; the line under its name says it at once.
  const wasWorking = useRef(false)
  useEffect(() => {
    if (wasWorking.current && !controller.isWorking) {
      void readBotCard(botId)
        .then(({ purpose }) => notifyLumaPurpose(botId, purpose))
        .catch(() => undefined)
    }
    wasWorking.current = controller.isWorking
  }, [controller.isWorking, botId])
  const { value: status } = useLumaStatus(props.target, props.sessionId)
  const refusals = useMemo(
    () =>
      new Map(
        controller.submissions.flatMap(({ dispatchState, clientMessageId, rejection }) => {
          const fact = dispatchState === 'rejected' ? readWholeAgentSessionFailureFact(rejection) : undefined
          return fact ? [[agentJournalSubmissionKey(clientMessageId), fact] as const] : []
        })
      ),
    [controller.submissions]
  )
  const said = useMemo(
    () => lumaRows(session.messages, controller.isWorking, controller.settledTurns, refusals),
    [session.messages, controller.isWorking, controller.settledTurns, refusals]
  )
  const rows = useMemo(
    () => {
      const hasMore = session.hasMore === true
      const placed = placeJobs(placeExchanges(placeFiles(said, made?.files ?? [], controller.isWorking, hasMore), asks?.exchanges ?? [], hasMore, controller.isWorking || settling), jobFeed?.jobs ?? [], hasMore)
      return placeTook(placeDecided(placed, marks?.decided ?? [], hasMore, leavingId), session.messages, controller.settledTurns)
    },
    [said, asks, jobFeed, session.hasMore, session.messages, marks, leavingId, controller.isWorking, controller.settledTurns, settling, made]
  )
  // Before the host has opened the turn, what is at hand belongs to the one before.
  const runningId = controller.isWorking ? controller.turnId : null
  const running = useMemo(() => {
    if (runningId === null) {
      return null
    }
    const { messages, whole } = runningTurn(session.messages, controller.settledTurns)
    return { messages, whole: whole || session.hasMore !== true, plan: planPlace(messages), any: stepLines(messages).length > 0 }
  }, [runningId, session.messages, session.hasMore, controller.settledTurns])
  /** The turn whose steps are looked at; the next one starts folded, and this one folds as it ends. */
  const [unfolded, setUnfolded] = useState<string | null>(null)
  const looksAt = running?.any && !prompt && unfolded === runningId ? running : null
  useTellTalking(botId, controller.isWorking ? spokenSoFar(session.messages) : 0)
  const talking = useTalking(botId)
  const { cards } = submits.queuedMessages
  const waiting = useMemo(() => waitingRows(cards), [cards])
  const [adding, setAdding] = useState<LumaJob | null>(null)
  const about = adding
    ? (jobFeed?.jobs.find((job) => job.id === adding.id && job.canAdd) ?? null)
    : null
  const addTo = async (job: LumaJob, text: string): Promise<void> => {
    try {
      await lumaJobs.add(props.target, job.id, text)
      setAdding(null)
      toEnd.current?.()
    } catch (error) {
      lumaError(error)
      throw error
    }
  }
  useEffect(() => {
    if (greets(bot.id) && session.messages.some((message) => message.role === 'user')) {
      greeted()
    }
  }, [bot.id, session.messages])
  const newest = useRef<readonly NativeChatMessage[]>(session.messages)
  newest.current = session.messages
  const takeBack = async (id: string): Promise<void> => {
    const card = cards.find(({ messageId }) => messageId === id)
    if (!card) {
      return
    }
    const known = new Set(newest.current.map((message) => message.id))
    await submits.queuedMessages.remove(id)
    // It was taken up in the same moment: then it is said, and stays said.
    if (newest.current.some((message) => message.role === 'user' && !known.has(message.id))) {
      return
    }
    appendToNativeChatComposerDraft(structuredAgentSessionDraftScopeKey(sessionId), {
      text: card.text,
      images: takesPictures ? (card.images ?? []).flatMap(({ path }) => (path ? [{ id: crypto.randomUUID(), path }] : [])) : []
    })
    composerRef.current?.focus({ caretAtEnd: true })
    toast('消息已撤回并返回输入框。已接收的指令仍可能执行。')
  }
  // The queue's own two ways on: all that a stop holds, or the one that stands still alone.
  const sendOn = async ({ id, paused }: LumaWaiting): Promise<void> => {
    await (paused === 'queue' ? submits.queuedMessages.resume() : submits.queuedMessages.steer(id))
  }
  const sayAgain = async ({ text, images }: LumaAgain): Promise<boolean> => {
    const sent = await transport.send(text, takesPictures ? images.map((path) => ({ id: crypto.randomUUID(), path })) : [])
    if (sent !== false) {
      toEnd.current?.()
    }
    return sent !== false
  }
  const nowRows = useRef(rows)
  nowRows.current = rows
  const sayNow = useRef(sayAgain)
  sayNow.current = sayAgain
  const busyNow = useRef(controller.isWorking)
  busyNow.current = controller.isWorking
  const cardsHere = useMemo(
    () => ({
      marks,
      pick: async (card: string, rev: number, picked: LumaCardPicked, send?: () => Promise<boolean>): Promise<boolean> => {
        const out = await pickOnCard(
          { sessionId, card, rev },
          picked,
          send ?? (() => sayNow.current({ label: '', text: picked.words, images: [] }))
        ).catch(() => false)
        if (!out) {
          toast.error('发送失败，请重试。')
        }
        return out
      },
      tick: (card: string, item: string, on: boolean) => changeCard({ do: 'tick', sessionId, card, item, on }),
      begun: (words: string): boolean => sentAndBegun(nowRows.current, words, busyNow.current).begun
    }),
    [marks, sessionId]
  )
  const stopLimit = status?.limit ?? null
  // A line of Lumako's own after it (a reminder it gave itself) leaves the stop where it was.
  const lastRow = rows.findLast((row) => row.kind !== 'when' && !(row.kind === 'trouble' && row.how === 'told'))
  const liveLimit = lastRow?.kind === 'limit' && !controller.isWorking ? lastRow.key : null
  const limitDesk = useMemo<LumaLimitDesk>(() => {
    const tell = (method: 'agentSession.cancelUsageLimitContinue' | 'agentSession.resumeUsageLimitContinue', { turnItemId, resetsAt }: LumaLimit): Promise<void> =>
      callStructuredAgentSession(props.target, method, { sessionId, turnItemId, resetsAt }).then(() => undefined, lumaError)
    return {
      live: liveLimit,
      limit: stopLimit,
      callOff: (limit) => tell('agentSession.cancelUsageLimitContinue', limit),
      takeUp: (limit) => tell('agentSession.resumeUsageLimitContinue', limit),
      goOn: () => sayNow.current({ label: '', text: '接着做', images: [] }),
      changeModel: () => openLumaPanel()
    }
  }, [liveLimit, stopLimit, props.target, sessionId])
  // Closed between the press and the sending: the chat's own record says whether the words went out.
  useEffect(() => {
    if (!marks || rows.length === 0) {
      return
    }
    for (const [card, { rev, picked }] of Object.entries(marks.cards)) {
      if (picked && !picked.sent && !isGoing(sessionId, card) && Date.now() - picked.at > 5_000) {
        const { sent } = sentAndBegun(rows, picked.words, false)
        void changeCard({ do: sent ? 'sent' : 'unsent', sessionId, card, rev }).catch(() => undefined)
      }
    }
  }, [marks, rows, sessionId])
  const drawing = useMemo(() => {
    const last = said.at(-1)
    return controller.isWorking && last?.kind === 'bot' && splitCards(last.text, true).arriving
  }, [said, controller.isWorking])
  // Its own turn is over; the owner still waits, for the other one.
  const asksNow = settling && doingWords(session.messages).startsWith('正在询问')
  const waitsFor = asks?.exchanges.findLast(({ state }) => state === 'asking' || state === 'thinking')?.who ?? null
  const room = useMemo(
    () => ({ mentions: [], placeholder: `给${bot.name}发消息`, plain: true as const }),
    [bot.name]
  )
  const pic = useLumaPic(bot)
  const { rootProps } = surface
  const failed = launch.lifecycle === 'failed' ? (launch.failure?.details ?? null) : null
  // Whoever answers the next message is who has to be connected.
  const next = switcher?.selectedAgent ?? agent
  const need = useModelNeed(isBotAgent(next) ? { ...bot, agent: next } : bot)
  const holdSend = (event: React.MouseEvent<HTMLElement>): void => {
    // By where it is: a button that is off hears nothing itself.
    const box = need.needed ? event.currentTarget.querySelector('[data-luma-send]')?.getBoundingClientRect() : undefined
    if (box && event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom) {
      event.preventDefault()
      event.stopPropagation()
      need.point()
    }
  }
  // It could not open without a model; now there is one.
  const reopen = useRef(false)
  useEffect(() => {
    if (need.needed) {
      reopen.current = true
    } else if (reopen.current) {
      reopen.current = false
      if (failed) {
        launch.retry()
      }
    }
  }, [need.needed, failed, launch])
  const signedOut =
    install.signIn !== null ||
    controller.unavailable?.reason === 'notSignedIn' ||
    failed?.reason === 'notSignedIn'

  return (
    <div
      ref={surface.rootRef}
      className="lm-chat"
      data-native-chat-root="true"
      tabIndex={-1}
      onPointerDownCapture={rootProps.onPointerDownCapture}
      onKeyDownCapture={rootProps.onKeyDownCapture}
    >
      <NativeChatLinkProviders
        links={{ onLinkClick, openFile: undefined }}
      >
        <LumaPlaceContext value={place}>
        <LumaCardsContext value={cardsHere}>
        <LumaLimitContext value={limitDesk}>
        {/* A new Bot's hello is on its way: the page stays as it is until there is something to read. */}
        {rows.length > 0 || waiting.length > 0 || leaving ? (
          <LumaTranscript
            rows={rows}
            bot={bot}
            folder={folder}
            chatKey={props.sessionId}
            working={controller.isWorking}
            notices={notices}
            hasOlder={session.hasMore === true}
            loadingOlder={session.loadingEarlier === true}
            loadOlder={() => void session.loadEarlier?.()}
            endRef={toEnd}
            target={props.target}
            onAdd={setAdding}
            waiting={waiting}
            onTakeBack={takeBack}
            onSendOn={sendOn}
            onAgain={sayAgain}
            steps={looksAt ? <LumaRunningSteps messages={looksAt.messages} whole={looksAt.whole} plan={looksAt.plan} /> : null}
          >
            {leaving ? (
              <LumaPrompt
                key={leaving.prompt.itemId}
                prompt={leaving.prompt}
                said={leaving.said}
                busy={leaving.prompt !== prompt || controller.awaitingPromptAuthority || held.holds(leaving.prompt)}
                respond={respond}
                step={step}
              />
            ) : null}
          </LumaTranscript>
        ) : (
          <LumaBlank
            bot={bot}
            state={need.needed && view.kind === 'error' ? 'empty' : view.kind === 'error' ? 'error' : view.kind === 'loading' ? 'loading' : 'empty'}
            onRetry={launch.retry}
            onExample={(text) => {
              appendToNativeChatComposerDraft(structuredAgentSessionDraftScopeKey(sessionId), { text, images: [] })
              composerRef.current?.focus({ caretAtEnd: true })
            }}
          />
        )}
        </LumaLimitContext>
        </LumaCardsContext>
        </LumaPlaceContext>
        <DropWords pic={pic} name={bot.name} />
        {/* Without a model the box can not send, and says nothing of why: Enter and the button point to the card instead. */}
        <div
          className="lm-dock"
          onKeyDownCapture={(event) => {
            if (need.needed && event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && (event.target as HTMLElement).isContentEditable) {
              event.preventDefault()
              event.stopPropagation()
              need.point()
            }
          }}
          onPointerDownCapture={holdSend}
          onClickCapture={holdSend}
        >
          <Doing
            pic={pic}
            since={running && !prompt ? controller.workingStartedAt : null}
            plan={prompt ? null : (running?.plan ?? null)}
            open={looksAt !== null}
            onToggle={running?.any && !prompt ? () => setUnfolded(looksAt ? null : runningId) : null}
            words={
              prompt
                ? '待确认'
                : !controller.isWorking
                  ? waitsFor
                    ? '正在询问其他 Bot'
                    : settling && asksNow ? doingWords(session.messages) : null
                  : stopControls.stopping
                    ? '正在停止'
                    : controller.turnActivity?.retry
                      ? '连接不稳定，正在重试'
                      : controller.turnActivity?.text === NATIVE_CHAT_COMPACTING_ACTIVITY
                        ? '正在整理对话'
                      : drawing
                        ? '正在生成内容'
                      : talking
                        ? '正在回复'
                        : doingWords(session.messages)
            }
          />
          {need.needed ? <ModelCard need={need} /> : <DockNote
            signedOut={signedOut}
            offline={
              outage !== null
                ? '连接失败，恢复后将继续发送。'
                : status?.state === 'offline'
                  ? status.text
                  : null
            }
            trouble={
              failed && !signedOut
                ? '对话加载失败，请重试。'
                : composerError
                  ? '消息发送失败。'
                  : null
            }
            onRetry={failed ? submits.retryLaunch : undefined}
          />}
          {prompt ? (
            <AnswerBox
              key={`${prompt.itemId}:${prompt.revision}:${step.answers.length}`}
              inputRef={questionAnswerInputRef}
              onAnswer={step.type}
            />
          ) : about ? (
            <AnswerBox
              key={about.id}
              about={about.title}
              onCancel={() => setAdding(null)}
              onAnswer={(text) => addTo(about, text)}
            />
          ) : (
            <NativeChatComposerModelContext value={<BoxModel bot={bot} chatAgent={agent} switcher={switcher} options={controller.optionSnapshot} setOption={controller.setStructuredOption} working={controller.isWorking} />}>
            <NativeChatComposer
              ref={composerRef}
              terminalTabId={props.tabId}
              paneKey={paneKey}
              draftScopeKey={structuredAgentSessionDraftScopeKey(props.sessionId)}
              targetPtyId={null}
              agent={agent}
              {...stopControls.composer}
              structuredTransport={need.needed ? { ...transport, sendBlockedReason: '请先连接模型，已保留输入内容。', send: () => { need.point(); return false } } : transport}
              notices={[]}
              unavailableHint={signedOut && !need.needed ? '请在「连接」中登录账号' : undefined}
              room={room}
              recallSource={{ messages: session.messages, withoutImageMarkers: true }}
            />
            </NativeChatComposerModelContext>
          )}
          <LumaCaret />
          <PlaceLine bot={bot} />
        </div>
      </NativeChatLinkProviders>
    </div>
  )
}

/** A question put to another Bot is listed a moment after the turn that put it is over. */
const LISTED_MS = 2_500
function useJustStopped(working: boolean): boolean {
  const [stopped, setStopped] = useState(!working)
  useEffect(() => {
    if (working) {
      setStopped(false)
      return
    }
    const timer = window.setTimeout(() => setStopped(true), LISTED_MS)
    return () => window.clearTimeout(timer)
  }, [working])
  return !working && !stopped
}

function DropWords({ pic, name }: { pic: LumaPic; name: string }): React.JSX.Element {
  return (
    <div className="lm-drop" aria-hidden>
      <LumaPicture pic={pic} size={88} />
      <h2>松开发送给{name}</h2>
      <p>照片、表格、PDF 均可</p>
    </div>
  )
}

/** One quiet line above the box, and only when something keeps words from going out. */
function DockNote({
  signedOut,
  offline,
  trouble,
  onRetry
}: {
  signedOut: boolean
  offline: string | null
  trouble: string | null
  onRetry?: () => void
}): React.JSX.Element | null {
  const words = signedOut ? '账号未登录。' : (offline ?? trouble)
  if (!words) {
    return null
  }
  return (
    <div className="lm-dock-note" role="status">
      {words}
      {signedOut ? (
        <button type="button" onClick={() => showLumaPage({ kind: 'links', tab: 'accounts' })}>
          登录
        </button>
      ) : onRetry && !offline ? (
        <button type="button" onClick={onRetry}>
          重试
        </button>
      ) : null}
    </div>
  )
}

function AnswerBox({
  inputRef,
  about,
  onCancel,
  onAnswer
}: {
  inputRef?: React.RefObject<HTMLTextAreaElement | null>
  /** The job these words are for; without one they answer the question above. */
  about?: string
  onCancel?: () => void
  /** Null: only the buttons above can answer. A refusal keeps the words in the box. */
  onAnswer: ((text: string) => void | Promise<void>) | null
}): React.JSX.Element {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const composing = useRef(false)
  const send = async (): Promise<void> => {
    if (!text.trim() || !onAnswer || busy) {
      return
    }
    setBusy(true)
    try {
      await onAnswer(text.trim())
      setText('')
    } catch {
      // Said already where it failed.
    }
    setBusy(false)
  }
  return (
    <form
      className="lm-answer"
      onSubmit={(event) => {
        event.preventDefault()
        void send()
      }}
    >
      {about ? (
        <span className="lm-chip">
          <span>补充：{about}</span>
          <button type="button" aria-label="取消补充" title="取消补充" onClick={onCancel}>
            <LumaIcon name="close" />
          </button>
        </span>
      ) : null}
      <textarea
        ref={inputRef}
        rows={1}
        value={text}
        disabled={!onAnswer}
        autoFocus={about !== undefined}
        aria-label={about ? `补充：${about}` : '回答'}
        placeholder={
          about
            ? '输入修改或补充内容'
            : onAnswer
              ? '选择上方选项或输入回答'
              : '选择上方选项'
        }
        onChange={(event) => setText(event.target.value)}
        onCompositionStart={() => {
          composing.current = true
        }}
        onCompositionEnd={() => {
          composing.current = false
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey && !composing.current) {
            event.preventDefault()
            void send()
          } else if (event.key === 'Escape' && onCancel) {
            event.preventDefault()
            onCancel()
          }
        }}
      />
      <button
        type="submit"
        data-luma-send=""
        aria-label="发送"
        disabled={!onAnswer || !text.trim() || busy}
      >
        <LumaIcon name="up" />
      </button>
    </form>
  )
}
