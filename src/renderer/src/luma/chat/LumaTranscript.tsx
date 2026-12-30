import { memo, useMemo, useEffect, useLayoutEffect, useRef } from 'react'
import { NativeChatPacedMarkdown } from '@/components/native-chat/markdown/NativeChatPacedMarkdown'
import type { NativeChatDeliveryNotice } from '@/components/native-chat/messages/rows/NativeChatMessageRow'
import type { NativeChatImageRefBlock } from '../../../../shared/native-chat/native-chat-types'
import type { Bot } from '../../../../shared/bot-types'
import type { LumaCard } from '../../../../shared/luma/cards/card-format'
import type { LumaJob } from '../../../../shared/luma/luma-contract'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { LumaAgain, LumaRow } from './chat-rows'
import { arrived, lumaTurns } from './chat-turns'
import { CardShell } from './cards/CardShell'
import { PageCard } from '../boards/PageCard'
import {pageReply} from '../../../../shared/luma/pages'
import { LumaCardView } from './cards/LumaCardView'
import { splitCards } from '../../../../shared/luma/cards/card-text'
import { chatTime, humanFailure } from './failure-words'
import { cutLongTables } from './long-blocks'
import { isLongSaid, longTitle } from './long-words'
import { LumaAskedItem } from './LumaAskedItem'
import { LumaCodeBlock, LumaLong } from './LumaBlocks'
import { lumaFilePath, LumaResultFiles, LumaSentFiles } from './LumaFileCard'
import { LumaLinkCards } from './LumaLinkCards'
import { LumaPictures } from './LumaPictures'
import { LumaRefer } from './LumaRefer'
import { lateWords } from '../../../../shared/luma/timer-words'
import { LumaLimitCard } from './LumaLimitCard'
import { CopyButton, Trouble, Waiting } from './LumaUnder'
import { resultParts, type LumaPart } from './result-parts'
import { LumaNewestContext, LumaRowContext, useNewestFiles } from './newest-files'
import { useLumaScroll } from './use-luma-scroll'
import type { LumaWaiting } from './waiting-rows'
import { sentFiles } from './sent-files'
import type { AgentSessionFailureFact } from '../../../../shared/agent-session/failures/agent-session-failure'
import { LumaExchangeLine } from './LumaExchangeLine'
import { LumaJobCard } from './LumaJobCard'
import { LumaLetters } from './LumaLetters'
import { LumaTook } from './LumaSteps'
import { isLumaMark, LumaNoteLine } from './LumaNoteLine'
import { showInArea } from '../open/open-area'
import { useLumaPlace } from '../open/place-context'
import { LumaIcon } from '../icons'
import { setLumaJump, useLumaJump } from '../state/jump'
import { dip, fadeIn, flyFrom } from '../motion/spring'

/** A file is noted a moment after the words that came with it. */
const JUMP_SLACK_MS = 3_000

export function LumaTranscript({
  rows,
  bot,
  folder,
  chatKey,
  working,
  notices,
  hasOlder,
  loadingOlder,
  loadOlder,
  endRef,
  target,
  onAdd,
  waiting,
  onTakeBack,
  onSendOn,
  onAgain,
  steps,
  children
}: {
  rows: readonly LumaRow[]
  bot: Bot | null
  /** The bot's own folder, which files it names are looked up in. */
  folder: string | null
  chatKey: string
  working: boolean
  notices: ReadonlyMap<string, NativeChatDeliveryNotice>
  hasOlder: boolean
  loadingOlder: boolean
  loadOlder: () => void
  /** Filled with "go to the newest line", which sending does. */
  endRef: React.RefObject<(() => void) | null>
  target: RuntimeClientTarget
  /** The owner has more to say about one job. */
  onAdd: (job: LumaJob) => void
  /** What the owner said while it was busy, not taken up yet. */
  waiting: readonly LumaWaiting[]
  /** Takes back words not taken up yet, into the box. */
  onTakeBack: (id: string) => Promise<void>
  /** Sends on words that stand still. */
  onSendOn: (row: LumaWaiting) => Promise<void>
  /** Goes on from where it failed or was stopped; false when the words did not go out. */
  onAgain: (again: LumaAgain) => Promise<boolean>
  /** What the running turn has done so far, while the owner looks at it. */
  steps: React.ReactNode
  /** What follows the last message: small cards, or a question. */
  children: React.ReactNode
}): React.JSX.Element {
  const scroll = useLumaScroll(hasOlder && !loadingOlder, loadOlder, chatKey)
  const { toEnd } = scroll
  useEffect(() => {
    endRef.current = toEnd
    return () => {
      endRef.current = null
    }
  }, [endRef, toEnd])
  const lastBot = rows.findLast((row) => row.kind === 'bot')
  const newest = rows.at(-1)
  const turns = useMemo(() => lumaTurns(rows), [rows])
  const fresh = useArrived(rows, chatKey)
  const newestFiles = useNewestFiles(rows)
  const lastTurn = turns.at(-1)
  const jump = useLumaJump()
  const wanted = jump?.sessionId === chatKey ? jump.at : null
  const { goTo, col } = scroll
  useEffect(() => {
    const oldest = turns.find(({ at }) => at !== null)?.at ?? null
    if (wanted === null || oldest === null || loadingOlder || !rows.some(({ kind }) => kind === 'me' || kind === 'bot')) {
      return
    }
    if (oldest > wanted + JUMP_SLACK_MS && hasOlder) {
      loadOlder()
      return
    }
    const turn = turns.findLast(({ who, at }) => who === 'bot' && at !== null && at <= wanted + JUMP_SLACK_MS) ?? turns[0]
    const element = turn && [...(col.current?.children ?? [])].find((child) => child.getAttribute('data-turn') === turn.key)
    setLumaJump(null)
    if (element) {
      // Pictures and cards above it are still finding their size.
      const timers = [0, 350, 900].map((ms) => window.setTimeout(() => goTo(element), ms))
      element.setAttribute('data-found', '')
      timers.push(window.setTimeout(() => element.removeAttribute('data-found'), 2_600))
    }
  }, [wanted, rows, turns, hasOlder, loadingOlder, loadOlder, goTo, col])
  // What follows the last message belongs beside the Bot's last words, or starts its next ones.
  const open = children ? (lastTurn?.who === 'bot' ? lastTurn : null) : undefined
  return (
    <LumaNewestContext value={newestFiles}>
      <div ref={scroll.log} className="lm-log" onScroll={scroll.onScroll} onClickCapture={scroll.onClickCapture} role="log" aria-label="对话">
        <div ref={scroll.col} className="lm-col">
          {hasOlder ? (
            <button type="button" className="lm-older" disabled={loadingOlder} onClick={loadOlder}>
              {loadingOlder ? '正在加载…' : '加载更早消息'}
            </button>
          ) : null}
          {turns.map((turn) => {
            const said = turn.rows.map((row) => (
              <Row
                key={row.key}
                row={row}
                fresh={fresh.has(row.key)}
                bot={bot}
                folder={folder}
                streaming={working && row === lastBot && row === newest}
                notice={row.kind === 'me' ? notices.get(row.message.id) : undefined}
                target={target}
                onAdd={onAdd}
                onAgain={row === newest && !working && waiting.length === 0 ? onAgain : undefined}
              />
            ))
            return turn.who === null ? (
              said
            ) : (
              <div key={turn.key} className="lm-turn" data-who={turn.who} data-turn={turn.key}>
                {turn.who === 'bot' ? (
                  <div className="lm-said">
                    {said}
                    {turn === open ? children : null}
                  </div>
                ) : (
                  said
                )}
              </div>
            )
          })}
          {open === null ? (
            <div className="lm-turn" data-who="bot">
              <div className="lm-said">{children}</div>
            </div>
          ) : null}
          {waiting.map((row) => (
            <div key={row.id} className="lm-turn" data-who="me">
              <Sent text={row.text} fresh waiting />
              <Waiting
                held={row.held}
                paused={row.paused !== null}
                onTakeBack={() => onTakeBack(row.id)}
                onSend={() => onSendOn(row)}
              />
            </div>
          ))}
          {steps}
        </div>
      </div>
      {scroll.away ? (
        <button
          type="button"
          className="lm-pill lm-down"
          onClick={toEnd}
        >
          返回最新消息
        </button>
      ) : null}
    </LumaNewestContext>
  )
}

function useArrived(rows: readonly LumaRow[], chatKey: string): ReadonlySet<string> {
  const last = useRef<{ chatKey: string; rows: readonly LumaRow[]; fresh: ReadonlySet<string> } | null>(null)
  if (last.current?.chatKey !== chatKey || last.current.rows !== rows) {
    const before = last.current?.chatKey === chatKey ? last.current.rows : null
    last.current = { chatKey, rows, fresh: arrived(before, rows) }
  }
  return last.current.fresh
}

/** Plays once, as its row first appears. */
function useEntrance<T extends Element>(fresh: boolean, play: (element: T) => void): React.RefObject<T | null> {
  const ref = useRef<T>(null)
  useLayoutEffect(() => {
    if (fresh && ref.current) {
      play(ref.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on the way in
  }, [])
  return ref
}

function Mine({
  fresh,
  waiting = false,
  children
}: {
  fresh: boolean
  /** Not taken up yet, so a little paler. */
  waiting?: boolean
  children: React.ReactNode
}): React.JSX.Element {
  const ref = useEntrance<HTMLDivElement>(fresh, (bubble) => {
    const dock = bubble.closest('.lm-chat')?.querySelector('.lm-dock')
    flyFrom(dock?.querySelector('[data-luma-send]') ?? null, bubble)
    dip(dock?.querySelector('[data-native-chat-dock-pinned]') ?? null)
  })
  return (
    <div ref={ref} className="lm-me" data-waiting={waiting ? '' : undefined}>
      {children}
    </div>
  )
}

/** What the owner sent: the files on their own, then the words. */
function Sent({ text, fresh, waiting = false }: { text: string; fresh: boolean; waiting?: boolean }): React.JSX.Element {
  const sent = useMemo(() => sentFiles(text), [text])
  return (
    <>
      {sent.files.length > 0 ? <LumaSentFiles paths={sent.files} /> : null}
      {sent.text ? (
        <Mine fresh={fresh} waiting={waiting}>
          {sent.text}
        </Mine>
      ) : null}
    </>
  )
}

export function Bubble({
  fresh = true,
  children,
  ...rest
}: { fresh?: boolean } & React.HTMLAttributes<HTMLDivElement> & {
    'data-wide'?: string
    'data-long'?: string
  }): React.JSX.Element {
  const ref = useEntrance<HTMLDivElement>(fresh, fadeIn)
  return (
    <div ref={ref} className="lm-b" {...rest}>
      {children}
    </div>
  )
}

function Entering({ fresh, children }: { fresh: boolean; children: React.ReactNode }): React.JSX.Element {
  const ref = useEntrance<HTMLDivElement>(fresh, fadeIn)
  return (
    <div ref={ref} className="lm-card-place">
      {children}
    </div>
  )
}

const Row = memo(function Row({
  row,
  fresh,
  bot,
  folder,
  streaming,
  notice,
  target,
  onAdd,
  onAgain
}: {
  row: LumaRow
  fresh: boolean
  bot: Bot | null
  folder: string | null
  streaming: boolean
  notice: NativeChatDeliveryNotice | undefined
  target: RuntimeClientTarget
  onAdd: (job: LumaJob) => void
  onAgain: ((again: LumaAgain) => Promise<boolean>) | undefined
}): React.JSX.Element {
  if (row.kind === 'when') {
    return <p className="lm-when">{chatTime(row.at ?? 0)}</p>
  }
  if (row.kind === 'timer') {
    return (
      <p className="lm-when" data-timer="">
        <LumaIcon name="clock" />
        {row.due === undefined ? `定时任务 ${chatTime(row.at ?? 0)}` : lateWords(row.due, row.at ?? undefined)}
      </p>
    )
  }
  if (row.kind === 'took') {
    return <LumaTook seconds={row.seconds} messages={row.messages} fresh={fresh} />
  }
  if (row.kind === 'limit') {
    return <LumaLimitCard rowKey={row.key} resetsAt={row.resetsAt} />
  }
  if (row.kind === 'goes-on') {
    return <p className="lm-when">{row.text}</p>
  }
  if (row.kind === 'job') {
    return <LumaJobCard job={row.job} target={target} onAdd={onAdd} />
  }
  if (row.kind === 'exchange') {
    return <LumaExchangeLine exchange={row.exchange} bot={bot} />
  }
  if (row.kind === 'trouble' && isLumaMark(row.key)) {
    return <LumaNoteLine id={row.key} text={row.text} bot={bot} fresh={fresh} />
  }
  if (row.kind === 'added') {
    return (
      <Mine fresh={fresh}>
        <small className="lm-about">补充：{row.title}</small>
        {row.text}
      </Mine>
    )
  }
  if (row.kind === 'decided') {
    return (
      <CardShell label="已确认" line={row.line} good={row.yes}>
        {null}
      </CardShell>
    )
  }
  if (row.kind === 'mail') {
    const line = row.how === 'question' ? `${row.who} 提问：${row.said}` : `${row.who} 转来：${row.said}`
    return (
      <details className="lm-mail">
        <summary>{line.replace(/\s+/g, ' ')}</summary>
        <LumaLetters
          id={row.key}
          title={`${row.who}提问`}
          letters={[
            { who: row.how === 'question' ? `${row.who}问` : `${row.who}转来`, text: row.said },
            { who: `${bot?.name ?? '我'}答`, text: row.answer || '未回复。' }
          ]}
        />
      </details>
    )
  }
  if (row.kind === 'trouble') {
    if (row.how === 'told') {
      return <Bubble fresh={fresh}>{row.text}</Bubble>
    }
    return row.how === 'note' ? <p className="lm-when">{row.text}</p> : <Trouble row={row} onAgain={onAgain} />
  }
  if (row.kind === 'asked') {
    return (
      <>
        {bot
          ? row.items.map((item) => (
              <LumaAskedItem key={item.questionId ?? item.uid} bot={bot} item={item} />
            ))
          : null}
      </>
    )
  }
  if (row.kind === 'me') {
    return (
      <>
        {row.images.length > 0 ? <LumaPictures paths={pathsOf(row.images)} mine /> : null}
        <Sent text={row.text} fresh={fresh} />
        <SendNotice notice={notice} />
      </>
    )
  }
  return <Said row={row} fresh={fresh} who={bot?.name ?? 'Bot'} folder={folder} streaming={streaming} />
})

const pathsOf = (images: readonly NativeChatImageRefBlock[]): string[] =>
  images.flatMap((image) => image.path ?? image.url ?? [])

/** One reply: its words, the addresses and pictures it gave lines of their own, and its files. */
function Said({
  row,
  fresh,
  who,
  folder,
  streaming
}: {
  row: Extract<LumaRow, { kind: 'bot' }>
  fresh: boolean
  who: string
  folder: string | null
  streaming: boolean
}): React.JSX.Element {
  const { home } = useLumaPlace()
  const page = useMemo(() => pageReply(row.text), [row.text])
  // While words are still arriving they stay one text; cards take their place once it is whole.
  const parts = useMemo(() => {
    const made: (LumaPart | { kind: 'card'; n: number; card: LumaCard } | { kind: 'words'; n: number; text: string })[] = []
    const keys: string[] = []
    const add = (key: string, part: (typeof made)[number]): void => {
      made.push(part)
      keys.push(key)
    }
    splitCards(page?.words ?? row.text, streaming).parts.forEach((part, at) => {
      if (part.is === 'card') {
        add(`card${part.n}`, { kind: 'card', n: part.n, card: part.card })
      } else if (part.is === 'words') {
        add(`card${part.n}`, { kind: 'words', n: part.n, text: part.text })
      } else {
        const inside: LumaPart[] = streaming ? [{ kind: 'text', text: part.text }] : resultParts(part.text)
        inside.forEach((entry, index) => add(`${at ? `${at}.` : ''}${index}`, entry))
      }
    })
    return made.map((part, at) => ({ ...part, key: keys[at]! }))
  }, [streaming, row.text, page])
  const inPlace = useMemo(
    () =>
      parts.map((part) =>
        part.kind === 'pictures'
          ? part.paths.map((path) =>
              /^(?:https?|data):/i.test(path) ? path : (lumaFilePath(path, folder) ?? path)
            )
          : []
      ),
    [parts, folder]
  )
  const shown = useMemo(() => [...pathsOf(row.images), ...inPlace.flat()], [row.images, inPlace])
  return (
    <>
      {row.images.length > 0 ? <LumaPictures paths={pathsOf(row.images)} /> : null}
      {parts.map((part, at) =>
        part.kind === 'card' ? (
          <Entering key={part.key} fresh={fresh}>
            <LumaCardView card={part.card} id={`${row.message.id}:${part.n}`} folder={folder} />
          </Entering>
        ) : part.kind === 'words' ? (
          <Bubble key={part.key} fresh={fresh}>
            <p className="lm-words lm-plain">{part.text}</p>
            <CopyButton />
          </Bubble>
        ) : part.kind === 'text' ? (
          <Bubble
            key={part.key}
            fresh={fresh}
            data-wide={/```|^\s*\||^::orca-visual/m.test(part.text) ? '' : undefined}
            data-long={isLongSaid(part.text) ? '' : undefined}
          >
            {(streaming ? [{ text: part.text, table: undefined }] : cutLongTables(part.text)).map(({ text, table }, piece) => {
              const id = `${row.message.id}:${part.key}${piece ? `:${piece}` : ''}`
              const words = (
                <NativeChatPacedMarkdown
                  key={piece}
                  rowKey={id}
                  // With it, a card the Bot drew stands in its words instead of the line that calls for it.
                  visualMessageId={row.message.id}
                  content={text}
                  variant="document"
                  className="lm-words"
                  renderCodeBlock={LumaCodeBlock}
                  linkifyFilePaths
                  streaming={streaming}
                  savedRevision={row.message.journalRevision}
                />
              )
              return table ? (
                <LumaLong key={piece} id={`table:${id}`} long count={table.rows} kind="table" title={table.title} whole={() => text}>
                  {words}
                </LumaLong>
              ) : (
                words
              )
            })}
            {isLongSaid(part.text) && !streaming ? (
              <div className="lm-b-foot">
                <button
                  type="button"
                  onClick={() =>
                    showInArea(home, {
                      kind: 'letters',
                      key: `said:${row.message.id}:${part.key}`,
                      title: longTitle(part.text, who),
                      letters: [{ who: `${who}的回答`, text: part.text }]
                    })
                  }
                >
                  在右侧打开
                </button>
              </div>
            ) : null}
            {streaming ? null : <CopyButton />}
          </Bubble>
        ) : part.kind === 'links' ? (
          <LumaLinkCards key={part.key} links={part.links} />
        ) : (
          <LumaPictures key={part.key} paths={inPlace[at] ?? []} />
        )
      )}
      {page?.pages.map(({ patch }, at) => <PageCard key={at} patch={patch} streaming={streaming} />)}
      {row.files.length > 0 ? (
        <LumaRowContext value={row.key}>
          <LumaResultFiles paths={row.files} sure={row.wrote} folder={folder} except={shown} />
        </LumaRowContext>
      ) : null}
      {row.refer && !streaming ? <LumaRefer {...row.refer} /> : null}
    </>
  )
}

/** Only a message that did not go out says so; a sent one says nothing. */
function SendNotice({
  notice
}: {
  notice: NativeChatDeliveryNotice | undefined
}): React.JSX.Element | null {
  // The card under it says why.
  if (!notice || notice.sending || (notice.failureKind && humanFailure({ kind: notice.failureKind } as AgentSessionFailureFact) !== null)) {
    return null
  }
  const again = notice.onRetry ?? notice.onSendAgain ?? notice.onSend
  return (
    <div className="lm-under" data-bad={notice.waiting ? undefined : ''} role="status">
      {notice.waiting ? '连接后自动发送' : '发送失败'}
      {again ? (
        <button type="button" onClick={again}>
          重试
        </button>
      ) : null}
    </div>
  )
}
