// Closing the window. Bots run under a process of their own that Orca leaves behind for the next start; the owner sees
// nothing of it. So here: with nothing under way and nothing to come everything goes; otherwise Lumako stays by the
// clock, says what for, and goes by itself once the last of it is done.
import { app, BrowserWindow, dialog } from 'electron'
import { goesOnWords, clock } from '../../shared/luma/clock-words'
import { readSharedBotChatTreeParts } from '../bots/bot-chat-tree-host'
import { getLocalPtyProvider } from '../ipc/pty/provider/registry'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { tellFromTray, setTrayWords } from '../tray/system-tray'
import { limitWaits } from './luma-limits'
import { lumaRuntime } from './luma-runtime'
import { lastToldAt, setLumaInSight, tellOwner } from './luma-tell'
import { tellOnce, timersAhead, type TimerAhead } from './luma-timers'

/** `asks`: it waits for the owner's word. */
export type Unfinished = { who: string; asks: boolean }
/** A chat whose account ran out, and that goes on by itself at `at`. */
export type LimitAhead = { who: string; at: number; guessed: boolean }
export type Left = { work: Unfinished[]; limits: LimitAhead[]; timers: TimerAhead[] }

const LOOK_MS = 2_000
/** Between one Bot's question and the answer that wakes it, nobody is at work for a moment. */
const QUIET_MS = 15_000
/** A note beside the clock opens Lumako when clicked, so it stays that long after one. */
const TOLD_MS = 5 * 60_000
const LISTED = 6

export const isLeft = ({ work, limits, timers }: Left): boolean => work.length + limits.length + timers.length > 0

export function unfinishedWords(list: readonly Unfinished[]): string {
  const names = (asks: boolean): string => [...new Set(list.filter((entry) => entry.asks === asks).map(({ who }) => who))].join('、')
  const [asking, working] = [names(true), names(false)]
  return [asking && `${asking}待确认`, working && `${working}未完成`].filter(Boolean).join('，')
}

/** One line for the icon: what is under way, else what comes next. */
export function leftWords({ work, limits, timers }: Left, now = Date.now()): string {
  const [limit, timer] = [limits[0], timers[0]]
  return work.length > 0
    ? unfinishedWords(work)
    : limit
      ? `${limit.who}的额度已用完，${goesOnWords(limit, now)}`
      : timer
        ? `下一项：${clock(timer.at, now)} ${timer.what}`
        : ''
}

/** Said once as the window goes; null when the owner has heard this kind before. */
export function stayingNote(left: Left, now = Date.now()): { kind: 'work' | 'limits' | 'timers'; text: string } {
  return left.work.length > 0
    ? { kind: 'work', text: `${unfinishedWords(left.work)}。完成后将自动退出，点击图标可打开应用。` }
    : left.limits.length > 0
      ? { kind: 'limits', text: `${leftWords(left, now)}，应用将在系统托盘运行。` }
      : { kind: 'timers', text: '存在定时任务，应用将在系统托盘运行。点击图标打开，右键退出。' }
}

/** What would not be done with Lumako gone, one line each. */
export function lostLines({ limits, timers }: Left, now = Date.now()): string[] {
  const lines = [
    ...limits.map((entry) => `${entry.who}：额度${entry.guessed ? '恢复后继续' : `${clock(entry.at, now)} 恢复后继续`}`),
    ...timers.map(({ at, what, who }) => `${clock(at, now)}　${what}（${who}）`)
  ]
  return lines.length > LISTED ? [...lines.slice(0, LISTED - 1), `还有 ${lines.length - LISTED + 1} 件`] : lines
}

export type LumaCloserDeps = {
  left: () => Promise<Left>
  /** Out of sight, for what is `left`. */
  hide: (left: Left) => void
  /** What is under way now, while out of sight; null once the window is back. */
  tell: (words: string | null) => void
  /** A Bot began to wait for the owner's word with no window to show it. */
  asks: (who: string) => void
  quit: () => void
  /** When a note was last shown beside the clock. */
  toldAt?: () => number
  now?: () => number
}

export function createLumaCloser({ left, hide, tell, asks, quit, toldAt = () => 0, now = Date.now }: LumaCloserDeps) {
  let round = 0
  let looking = false
  let timer: ReturnType<typeof setTimeout> | undefined
  // What can't be read may be work: better to stay than to cut it off.
  const read = (): Promise<Left> => left().catch(() => ({ work: [{ who: 'Bot', asks: false }], limits: [], timers: [] }))
  const askers = ({ work }: Left): string[] => [...new Set(work.filter((entry) => entry.asks).map(({ who }) => who))]
  const watch = (mine: number, quietSince: number | null, known: readonly string[]): void => {
    timer = setTimeout(() => {
      void read().then((next) => {
        if (mine !== round) {
          return
        }
        const asking = askers(next)
        asking.filter((who) => !known.includes(who)).forEach((who) => asks(who))
        if (isLeft(next)) {
          tell(leftWords(next, now()))
          watch(mine, null, asking)
        } else if (quietSince !== null && now() - quietSince >= QUIET_MS && now() - toldAt() >= TOLD_MS) {
          quit()
        } else {
          watch(mine, quietSince ?? now(), asking)
        }
      })
    }, LOOK_MS)
  }
  return {
    read,
    close: async (): Promise<void> => {
      if (looking) {
        return
      }
      looking = true
      const list = await read()
      looking = false
      if (!isLeft(list)) {
        quit()
        return
      }
      clearTimeout(timer)
      round += 1
      hide(list)
      tell(leftWords(list, now()))
      watch(round, null, askers(list))
    },
    /** The owner opened it again. */
    shown: (): void => {
      clearTimeout(timer)
      round += 1
      tell(null)
    }
  }
}

async function terminalsAtWork(): Promise<boolean> {
  const provider = getLocalPtyProvider()
  const open = await provider.listProcesses()
  const busy = await Promise.all(open.map(({ id }) => provider.hasChildProcesses(id).catch(() => false)))
  return busy.includes(true)
}

async function workNow(runtime: OrcaRuntimeService): Promise<Unfinished[]> {
  const found = await Promise.all(
    runtime.bots.list().map(async (bot): Promise<Unfinished[]> => {
      const { tree } = await readSharedBotChatTreeParts(runtime, { botId: bot.id })
      const open = tree.chats.filter(({ closed }) => !closed)
      const asks = open.some((chat) => chat.live === 'needs-you' || chat.running.some(({ state }) => state === 'needs-you'))
      return asks || open.some((chat) => chat.live === 'replying' || chat.running.length > 0) ? [{ who: bot.name, asks }] : []
    })
  )
  const terminals = await terminalsAtWork().catch(() => false)
  return [...found.flat(), ...(terminals ? [{ who: '终端程序', asks: false }] : [])]
}

export async function leftNow(runtime: OrcaRuntimeService | null = lumaRuntime()): Promise<Left> {
  if (!runtime) {
    return { work: [], limits: [], timers: [] }
  }
  return { work: await workNow(runtime), limits: limitWaits(runtime), timers: timersAhead(runtime) }
}

let hidden: BrowserWindow | null = null
const closer = createLumaCloser({
  left: leftNow,
  hide: (left) => {
    hidden?.hide()
    const { kind, text } = stayingNote(left)
    // Work is said each time, as it differs; the rest once is enough.
    void (kind === 'work' ? Promise.resolve(true) : tellOnce(kind))
      .catch(() => true)
      .then((first) => first && tellFromTray('Kopu 正在后台运行', text))
  },
  tell: setTrayWords,
  asks: (who) => {
    const bot = lumaRuntime()?.bots.list().find(({ name }) => name === who)
    if (bot) {
      tellOwner(bot, '有操作待确认。确认前不会执行，请打开应用查看。', true)
    }
  },
  toldAt: lastToldAt,
  quit: () => app.quit()
})
setLumaInSight(() => BrowserWindow.getAllWindows().some((window) => window.isVisible() && !window.isMinimized()))
const watched = new WeakSet<BrowserWindow>()

/** The window's own close, once: it is quit or put out of sight from here. */
export function closeLumaWindow(window: BrowserWindow): void {
  hidden = window
  if (!watched.has(window)) {
    watched.add(window)
    window.on('show', closer.shown)
  }
  void closer.close()
}

/** 「退出」 by the clock: at once, unless something would be cut off or not be done. */
export async function quitLuma(): Promise<void> {
  const left = await closer.read()
  if (isLeft(left)) {
    const working = left.work.length > 0
    const lost = lostLines(left)
    const { response } = await dialog.showMessageBox({
      type: 'question',
      title: 'Kopu',
      message: working ? unfinishedWords(left.work) : '退出后，以下任务将无法按时执行',
      detail: [
        working ? `立即退出将中断任务。${lost.length > 0 ? '' : '选择等待后，任务完成时 Kopu 将自动退出。'}` : '',
        working && lost.length > 0 ? '以下任务也将无法按时执行：' : '',
        ...lost,
        lost.length > 0 ? '\n下次启动时，未超过时限的任务将补执行一次。' : ''
      ]
        .filter(Boolean)
        .join('\n'),
      buttons: [working ? '等待完成' : '取消', '退出 Kopu'],
      defaultId: 0,
      cancelId: 0,
      noLink: true
    })
    if (response === 0) {
      return
    }
  }
  app.quit()
}
