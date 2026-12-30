// @vitest-environment happy-dom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LumaMadeFile } from '../../../../shared/luma/views'
import { selectTodayFiles } from './today-data'
import {
  TODAY_PHRASE_MS,
  TODAY_SEEN_KEY,
  computeTodayPill,
  formatNewFilesPhrase,
  madeFilePhraseKind,
  useTodayPillController,
  type PillFileRef
} from './today-pill'

describe('today-pill pure helpers', () => {
  it('classifies file types into 表格 / 文档 / 图片 / 网页 / 文件 and formats batch phrases', () => {
    expect(madeFilePhraseKind('月度账单.xlsx')).toBe('表格')
    expect(madeFilePhraseKind('export.csv')).toBe('表格')
    expect(madeFilePhraseKind('周报.docx')).toBe('文档')
    expect(madeFilePhraseKind('笔记.md')).toBe('文档')
    expect(madeFilePhraseKind('报告.pdf')).toBe('文档')
    expect(madeFilePhraseKind('封面.png')).toBe('图片')
    expect(madeFilePhraseKind('原型.html')).toBe('网页')
    expect(madeFilePhraseKind('archive.zip')).toBe('文件')

    expect(formatNewFilesPhrase([{ path: '预算.xlsx' }])).toBe('表格已生成')
    expect(formatNewFilesPhrase([{ path: '方案.md' }])).toBe('文档已生成')
    expect(formatNewFilesPhrase([{ path: '海报.jpg' }])).toBe('图片已生成')
    expect(formatNewFilesPhrase([{ path: 'demo.html' }])).toBe('网页已生成')
    expect(formatNewFilesPhrase([{ path: 'data.bin' }])).toBe('文件已生成')
    expect(
      formatNewFilesPhrase([{ path: 'a.xlsx' }, { path: 'b.md' }, { path: 'c.png' }])
    ).toBe('3 个文件已生成')
  })

  it('prioritizes waiting decisions (yellow) over blue dot and short phrase, with clear screen-reader labels', () => {
    expect(
      computeTodayPill({ waitingCount: 0, hasUnseenFiles: false, activePhrase: null })
    ).toEqual({
      state: 'idle',
      text: '动态',
      showDot: false,
      isPhrase: false,
      ariaLabel: '打开动态'
    })

    expect(
      computeTodayPill({ waitingCount: 0, hasUnseenFiles: true, activePhrase: '表格已生成' })
    ).toEqual({
      state: 'new',
      text: '表格已生成',
      showDot: true,
      isPhrase: true,
      ariaLabel: '动态：表格已生成'
    })

    expect(
      computeTodayPill({ waitingCount: 0, hasUnseenFiles: true, activePhrase: null })
    ).toEqual({
      state: 'new',
      text: '动态',
      showDot: true,
      isPhrase: false,
      ariaLabel: '动态：有未查看的新文件'
    })

    // Yellow overrides both blue dot and short phrase
    expect(
      computeTodayPill({ waitingCount: 1, hasUnseenFiles: true, activePhrase: '表格已生成' })
    ).toEqual({
      state: 'wait',
      text: '待确认',
      showDot: false,
      isPhrase: false,
      ariaLabel: '动态：有 1 项待确认'
    })

    expect(
      computeTodayPill({ waitingCount: 2, hasUnseenFiles: true, activePhrase: null })
    ).toEqual({
      state: 'wait',
      text: '2 项待确认',
      showDot: false,
      isPhrase: false,
      ariaLabel: '动态：有 2 项待确认'
    })

    // Waiting for quota recovery (lives in working, not waitingCount/unseenFiles) stays idle: never yellow, never blue dot
    expect(
      computeTodayPill({ waitingCount: 0, hasUnseenFiles: false, activePhrase: null }).state
    ).toBe('idle')
  })
})

function PillHarness(props: {
  loaded: boolean
  files: readonly PillFileRef[]
  waitingCount: number
  panelOpen: boolean
  pillVisible: boolean
  now?: () => number
}) {
  const { visual, popSeq } = useTodayPillController(props)
  return (
    <div
      data-state={visual.state}
      data-text={visual.text}
      data-dot={visual.showDot ? '1' : '0'}
      data-phrase={visual.isPhrase ? '1' : '0'}
      data-pop={String(popSeq)}
      aria-label={visual.ariaLabel}
    />
  )
}

describe('useTodayPillController', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.useFakeTimers()
    vi.setSystemTime(1500)
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('never pops a phrase on startup, pops once for newly arrived files for 3s then shrinks to dot, and clears persistently once panel opens', () => {
    const oldFile: PillFileRef = { id: 'f0', path: '旧表.xlsx', at: 1000 }
    // Even if an unseen file existed before restart, startup shows steady dot without popping a phrase.
    localStorage.setItem(TODAY_SEEN_KEY, '500')

    const { rerender, container } = render(
      <PillHarness loaded files={[oldFile]} waitingCount={0} panelOpen={false} pillVisible />
    )
    const el = () => container.firstElementChild!
    expect(el().getAttribute('data-state')).toBe('new')
    expect(el().getAttribute('data-text')).toBe('动态')
    expect(el().getAttribute('data-dot')).toBe('1')
    expect(el().getAttribute('data-phrase')).toBe('0')

    // New file arrives -> pops short phrase for 3s
    const newTable: PillFileRef = { id: 'f1', path: '预算.xlsx', at: 2000 }
    rerender(
      <PillHarness loaded files={[newTable, oldFile]} waitingCount={0} panelOpen={false} pillVisible />
    )
    expect(el().getAttribute('data-text')).toBe('表格已生成')
    expect(el().getAttribute('data-phrase')).toBe('1')
    expect(el().getAttribute('data-dot')).toBe('1')

    // Two more arrive within the 3s burst -> updates to 3 个文件做好了 without double-popping
    const popBefore = el().getAttribute('data-pop')
    const f2: PillFileRef = { id: 'f2', path: '报告.md', at: 2100 }
    const f3: PillFileRef = { id: 'f3', path: '海报.png', at: 2200 }
    rerender(
      <PillHarness
        loaded
        files={[f3, f2, newTable, oldFile]}
        waitingCount={0}
        panelOpen={false}
        pillVisible
      />
    )
    expect(el().getAttribute('data-text')).toBe('3 个文件已生成')
    expect(el().getAttribute('data-pop')).toBe(popBefore)

    // After 3s -> shrinks back to 「动态」 + blue dot
    act(() => {
      vi.advanceTimersByTime(TODAY_PHRASE_MS)
    })
    expect(el().getAttribute('data-text')).toBe('动态')
    expect(el().getAttribute('data-dot')).toBe('1')
    expect(el().getAttribute('data-phrase')).toBe('0')

    // Open 「动态」 panel -> marks seen persistently
    rerender(
      <PillHarness
        loaded
        files={[f3, f2, newTable, oldFile]}
        waitingCount={0}
        panelOpen
        pillVisible={false}
      />
    )
    expect(Number(localStorage.getItem(TODAY_SEEN_KEY))).toBeGreaterThanOrEqual(2200)

    // Close panel again -> stays idle with no blue dot
    rerender(
      <PillHarness
        loaded
        files={[f3, f2, newTable, oldFile]}
        waitingCount={0}
        panelOpen={false}
        pillVisible
      />
    )
    expect(el().getAttribute('data-state')).toBe('idle')
    expect(el().getAttribute('data-dot')).toBe('0')

    // Simulate app restart: remounting with same files still stays idle and never re-pops
    cleanup()
    const restarted = render(
      <PillHarness
        loaded
        files={[f3, f2, newTable, oldFile]}
        waitingCount={0}
        panelOpen={false}
        pillVisible
      />
    )
    expect(restarted.container.firstElementChild!.getAttribute('data-state')).toBe('idle')
    expect(restarted.container.firstElementChild!.getAttribute('data-dot')).toBe('0')
    expect(restarted.container.firstElementChild!.getAttribute('data-phrase')).toBe('0')
  })

  it('keeps yellow priority while waiting and does not pollute later single-file bursts', () => {
    const base: PillFileRef = { id: 'b0', path: '旧文档.md', at: 1000 }
    localStorage.setItem(TODAY_SEEN_KEY, '1000')

    const { rerender, container } = render(
      <PillHarness loaded files={[base]} waitingCount={1} panelOpen={false} pillVisible />
    )
    const el = () => container.firstElementChild!
    expect(el().getAttribute('data-state')).toBe('wait')
    expect(el().getAttribute('data-text')).toBe('待确认')

    // New file arrives while waiting -> stays yellow, does NOT pop phrase
    const duringWait: PillFileRef = { id: 'b1', path: '草稿.md', at: 2000 }
    rerender(
      <PillHarness
        loaded
        files={[duringWait, base]}
        waitingCount={1}
        panelOpen={false}
        pillVisible
      />
    )
    expect(el().getAttribute('data-state')).toBe('wait')
    expect(el().getAttribute('data-text')).toBe('待确认')

    // Waiting decision resolves -> reveals steady blue dot (not stale phrase)
    rerender(
      <PillHarness
        loaded
        files={[duringWait, base]}
        waitingCount={0}
        panelOpen={false}
        pillVisible
      />
    )
    expect(el().getAttribute('data-state')).toBe('new')
    expect(el().getAttribute('data-text')).toBe('动态')
    expect(el().getAttribute('data-dot')).toBe('1')
    expect(el().getAttribute('data-phrase')).toBe('0')

    // Later single image arrives -> pops 「图片做好了」 (NOT 「2 个文件做好了」)
    const laterImg: PillFileRef = { id: 'b2', path: '海报.png', at: 3000 }
    rerender(
      <PillHarness
        loaded
        files={[laterImg, duringWait, base]}
        waitingCount={0}
        panelOpen={false}
        pillVisible
      />
    )
    expect(el().getAttribute('data-text')).toBe('图片已生成')
    expect(el().getAttribute('data-phrase')).toBe('1')
  })

  it('uses the shared registered-deliverable record for files in other folders and ignores old-chat backfills after upgrade', () => {
    const todayNoon = new Date(2026, 11, 26, 12, 0, 0).getTime()
    const yesterday = new Date(2026, 11, 25, 18, 0, 0).getTime()
    const earlierToday = new Date(2026, 11, 26, 9, 0, 0).getTime()
    const appStartedAt = new Date(2026, 11, 26, 15, 0, 0).getTime()
    let clock = appStartedAt
    const now = () => clock

    // Owner already opened 「动态」 at 10:00 before upgrade; an old chat from 09:00 and a yesterday chat get backfilled on upgrade.
    localStorage.setItem(TODAY_SEEN_KEY, String(new Date(2026, 11, 26, 10, 0, 0).getTime()))

    const backfilledYesterday: LumaMadeFile = {
      id: 'F1',
      name: '旧周报.docx',
      kind: 'document',
      path: 'D:\\别的文件夹\\旧周报.docx',
      size: 1024,
      exists: true,
      at: yesterday,
      botId: 'bot-1',
      sessionId: 's-old-1'
    }
    const backfilledEarlier: LumaMadeFile = {
      id: 'F2',
      name: '上午底稿.xlsx',
      kind: 'sheet',
      path: 'D:\\别的文件夹\\上午底稿.xlsx',
      size: 2048,
      exists: true,
      at: earlierToday,
      botId: 'bot-1',
      sessionId: 's-old-2'
    }
    const backfilledMidday: LumaMadeFile = {
      id: 'F3',
      name: '中午补出的表.xlsx',
      kind: 'sheet',
      path: 'D:\\别的文件夹\\中午补出的表.xlsx',
      size: 2048,
      exists: true,
      at: todayNoon,
      botId: 'bot-1',
      sessionId: 's-old-3'
    }

    // 1. Startup with backfilled old files (yesterday + 09:00): yesterday filtered out of 「刚做好」, 09:00 <= seenAt -> idle, zero pop!
    const startupFiles = selectTodayFiles([backfilledEarlier, backfilledYesterday], [], clock)
    expect(startupFiles.map((f) => f.name)).toEqual(['上午底稿.xlsx'])

    const { rerender, container } = render(
      <PillHarness
        loaded
        files={startupFiles}
        waitingCount={0}
        panelOpen={false}
        pillVisible
        now={now}
      />
    )
    const el = () => container.firstElementChild!
    expect(el().getAttribute('data-state')).toBe('idle')
    expect(el().getAttribute('data-phrase')).toBe('0')

    // 2. Even if an upgraded old chat from 12:00 (3h before app startup at 15:00) is backfilled AFTER initial load,
    // it appears in 「刚做好」 without popping a 3s short phrase as if it were brand new!
    const afterBackfill = selectTodayFiles(
      [backfilledMidday, backfilledEarlier, backfilledYesterday],
      [],
      clock
    )
    expect(afterBackfill.map((f) => f.name)).toEqual(['中午补出的表.xlsx', '上午底稿.xlsx'])
    rerender(
      <PillHarness
        loaded
        files={afterBackfill}
        waitingCount={0}
        panelOpen={false}
        pillVisible
        now={now}
      />
    )
    expect(el().getAttribute('data-phrase')).toBe('0')
    expect(el().getAttribute('data-text')).toBe('动态')

    // 3. Same path flipping id from sha256 to registered F-id at the same timestamp does NOT pop either
    const flippedId: LumaMadeFile = { ...backfilledMidday, id: 'a1b2c3d4e5f6' }
    rerender(
      <PillHarness
        loaded
        files={selectTodayFiles([flippedId, backfilledEarlier], [], clock)}
        waitingCount={0}
        panelOpen={false}
        pillVisible
        now={now}
      />
    )
    expect(el().getAttribute('data-phrase')).toBe('0')

    // 4. A brand-new registered deliverable in ANOTHER folder (only known via files.json, outside Bot home) arrives live at 15:02!
    clock = appStartedAt + 120_000
    const newExternalSheet: LumaMadeFile = {
      id: 'F4',
      name: '季度预算.xlsx',
      kind: 'sheet',
      path: 'E:\\项目目录\\导出\\季度预算.xlsx',
      size: 4096,
      exists: true,
      at: clock,
      botId: null,
      sessionId: 's-live'
    }
    const withExternal = selectTodayFiles([newExternalSheet, backfilledMidday, backfilledEarlier], [], clock)
    expect(withExternal[0]?.path).toBe('E:\\项目目录\\导出\\季度预算.xlsx')
    rerender(
      <PillHarness
        loaded
        files={withExternal}
        waitingCount={0}
        panelOpen={false}
        pillVisible
        now={now}
      />
    )
    expect(el().getAttribute('data-state')).toBe('new')
    expect(el().getAttribute('data-text')).toBe('表格已生成')
    expect(el().getAttribute('data-phrase')).toBe('1')
    expect(el().getAttribute('data-dot')).toBe('1')

    // Shrinks back to 「动态」+蓝点 after 3s
    act(() => {
      vi.advanceTimersByTime(TODAY_PHRASE_MS)
    })
    expect(el().getAttribute('data-text')).toBe('动态')
    expect(el().getAttribute('data-dot')).toBe('1')
    expect(el().getAttribute('data-phrase')).toBe('0')

    // 5. Upgrading from a version before 「动态」 (no TODAY_SEEN_KEY yet) with backfilled old-chat files stays idle with zero dot & zero phrase
    cleanup()
    localStorage.clear()
    const upgraded = render(
      <PillHarness
        loaded
        files={selectTodayFiles([backfilledMidday, backfilledEarlier, backfilledYesterday], [], clock)}
        waitingCount={0}
        panelOpen={false}
        pillVisible
        now={now}
      />
    )
    expect(upgraded.container.firstElementChild!.getAttribute('data-state')).toBe('idle')
    expect(upgraded.container.firstElementChild!.getAttribute('data-dot')).toBe('0')
    expect(upgraded.container.firstElementChild!.getAttribute('data-phrase')).toBe('0')
  })

  it('marks what is there as seen once while 「动态」 is open, however slow the computer is', () => {
    // On a busy computer each pass takes a millisecond or more: marking it seen must not ask for marking it again.
    let clock = 1_000
    let looks = 0
    const slow = (): number => {
      looks += 1
      if (looks > 60) {
        throw new Error('marked seen over and over')
      }
      return (clock += 1)
    }
    const file = { id: 'f1', path: 'D:\\工作\\进度.xlsx', at: 900 }
    const view = render(<PillHarness loaded files={[]} waitingCount={0} panelOpen pillVisible={false} now={slow} />)
    view.rerender(<PillHarness loaded files={[file]} waitingCount={0} panelOpen pillVisible={false} now={slow} />)
    expect(looks).toBeLessThan(10)
    expect(view.container.firstElementChild!.getAttribute('data-dot')).toBe('0')
  })
})
