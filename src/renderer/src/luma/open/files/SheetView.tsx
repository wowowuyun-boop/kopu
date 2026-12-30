import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { columnName, type Sheet } from '../../../../../shared/luma/files/sheets'
import type { LumaPlace } from '../open-actions'
import { FileTrouble, Opening } from './FileTrouble'
import { measureSheet, placeAt, roughWidth, type SheetMeasures } from './sheet-measures'
import type { LumaBook } from './use-office-file'

const HEAD = 26
const MORE = 240

type Sight = { top: number; left: number; width: number; height: number }

function Cells({ sheet, measures, rows, columns }: { sheet: Sheet; measures: SheetMeasures; rows: readonly number[]; columns: readonly [number, number] }): React.JSX.Element {
  const { across, down, merges, covered } = measures
  const found: React.JSX.Element[] = []
  const hidden = new Set<string>()
  const put = (row: number, column: number): void => {
    const line = sheet.rows[row]
    const text = line?.cells[column]
    const look = sheet.looks[line?.looks[column] ?? -1]
    const merge = merges.get(`${row}:${column}`)
    if (covered.has(`${row}:${column}`) || hidden.has(`${row}:${column}`)) {
      return
    }
    const left = across[column]!
    const top = down[row]!
    let right = across[Math.min(merge ? merge.right + 1 : column + 1, across.length - 1)]!
    const bottom = down[Math.min(merge ? merge.bottom + 1 : row + 1, down.length - 1)]!
    if (right <= left || bottom <= top) {
      return
    }
    // Long words run on over the empty cells beside them.
    let over = false
    if (text && !merge && !look?.wrap && !look?.fill && (look?.side ?? 'left') === 'left' && roughWidth(text) + 16 > right - left) {
      for (let next = column + 1; next < sheet.columns && right - left < 900 && !line?.cells[next] && !sheet.looks[line?.looks[next] ?? -1]?.fill && !covered.has(`${row}:${next}`) && !merges.has(`${row}:${next}`); next += 1) {
        right = across[next + 1]!
        over = true
        hidden.add(`${row}:${next}`)
      }
    }
    found.push(
      <div
        key={`${row}:${column}`}
        className="lm-cell"
        data-side={look?.side}
        data-wrap={look?.wrap || merge || text?.includes('\n') ? '' : undefined}
        data-fill={look?.fill ? '' : undefined}
        data-own={look?.color ? '' : undefined}
        data-over={over ? '' : undefined}
        title={text && roughWidth(text) + 16 > right - left ? text : undefined}
        style={{
          left,
          top,
          width: right - left,
          height: bottom - top,
          ...(look?.fill ? { background: look.fill } : {}),
          ...(look?.color ? { '--lm-own': look.color } : {}),
          ...(look?.bold ? { fontWeight: 'var(--lm-w-t)' } : {}),
          ...(look?.italic ? { fontStyle: 'italic' } : {}),
          ...(look?.strike ? { textDecoration: 'line-through' } : {})
        }}
      >
        {text ? <span>{text}</span> : null}
      </div>
    )
  }
  const shown = new Set(rows)
  for (const row of rows) {
    for (let column = columns[0]; column < columns[1]; column += 1) {
      put(row, column)
    }
  }
  // Joined cells that begin out of sight and reach into it.
  for (const merge of merges.values()) {
    const first = rows[0] ?? 0
    const last = rows.at(-1) ?? 0
    const inside = shown.has(merge.top) && merge.left >= columns[0] && merge.left < columns[1]
    if (!inside && merge.top <= last && merge.bottom >= first && merge.left < columns[1] && merge.right >= columns[0]) {
      put(merge.top, merge.left)
    }
  }
  return <>{found}</>
}

function Grid({ sheet }: { sheet: Sheet }): React.JSX.Element {
  const box = useRef<HTMLDivElement>(null)
  const [sight, setSight] = useState<Sight>({ top: 0, left: 0, width: 800, height: 600 })
  const measures = useMemo(() => measureSheet(sheet), [sheet])
  const { across, down } = measures
  const look = useCallback(() => {
    const element = box.current
    if (element) {
      setSight({ top: element.scrollTop, left: element.scrollLeft, width: element.clientWidth, height: element.clientHeight })
    }
  }, [])
  useLayoutEffect(() => {
    const element = box.current
    if (!element) {
      return
    }
    look()
    const watch = new ResizeObserver(look)
    watch.observe(element)
    return () => watch.disconnect()
  }, [look])
  const wide = across.at(-1)!
  const high = down.at(-1)!
  // Rows that stay in sight must leave room for the others.
  const frozen = sheet.frozen && down[sheet.frozen]! < sight.height * 0.5 ? sheet.frozen : 0
  const still = down[frozen]!
  const side = Math.max(38, String(sheet.rows.length).length * 8 + 16)
  const first = Math.max(frozen, placeAt(down, sight.top + still - MORE))
  const last = Math.min(sheet.rows.length, placeAt(down, sight.top + sight.height + MORE) + 1)
  const from = Math.min(placeAt(across, sight.left - MORE), Math.max(0, sheet.columns - 1))
  const to = Math.min(sheet.columns, placeAt(across, sight.left + sight.width + MORE) + 1)
  const rows = Array.from({ length: Math.max(0, last - first) }, (_, at) => first + at)
  const top = Array.from({ length: frozen }, (_, at) => at)
  const numbers = (list: readonly number[]): React.JSX.Element[] =>
    list.flatMap((row) => (down[row + 1]! > down[row]! ? [<i key={row} style={{ top: down[row], height: down[row + 1]! - down[row]! }}>{row + 1}</i>] : []))
  return (
    // Drawn only where it is looked at, so the reader is told how much there is.
    <div ref={box} className="lm-grid" role="table" aria-rowcount={sheet.rows.length} aria-colcount={sheet.columns} aria-label="表格" tabIndex={0} onScroll={look}>
      <div style={{ width: side + wide + 40, height: HEAD + high + 40 }}>
        <div className="lm-grid-head" style={{ height: HEAD + still, width: side + wide }}>
          <div className="lm-grid-side" style={{ width: side, height: HEAD + still }}>
            <div style={{ top: HEAD }}>{numbers(top)}</div>
          </div>
          <div className="lm-grid-names" style={{ left: side, width: wide }}>
            {Array.from({ length: Math.max(0, to - from) }, (_, at) => from + at).map((column) =>
              across[column + 1]! > across[column]! ? (
                <i key={column} style={{ left: across[column], width: across[column + 1]! - across[column]!, height: HEAD }}>
                  {columnName(column)}
                </i>
              ) : null
            )}
          </div>
          <div className="lm-grid-cells" style={{ left: side, top: HEAD, width: wide, height: still }}>
            <Cells sheet={sheet} measures={measures} rows={top} columns={[from, to]} />
          </div>
        </div>
        <div className="lm-grid-body" style={{ height: high - still }}>
          <div className="lm-grid-side" style={{ width: side, height: high - still }}>
            <div style={{ top: -still }}>{numbers(rows)}</div>
          </div>
          <div className="lm-grid-cells" style={{ left: side, top: -still, width: wide, height: high, backgroundPositionY: 0 }}>
            <Cells sheet={sheet} measures={measures} rows={rows} columns={[from, to]} />
          </div>
        </div>
      </div>
    </div>
  )
}

/** A workbook: its sheets below, as Excel has them, and what was left out. */
export function SheetView({ book, turn, path, place }: { book: LumaBook; turn: (at: number) => void; path: string; place: LumaPlace }): React.JSX.Element {
  const { sheet, names, at } = book
  const whole = typeof sheet === 'object' ? sheet : null
  const notes = whole
    ? [
        whole.total > whole.rows.length ? `只显示前 ${whole.rows.length} 行，共 ${whole.total} 行。` : null,
        whole.uncounted ? '部分公式未保存计算结果，已显示原公式。' : null
      ].filter(Boolean)
    : []
  return (
    <>
      {sheet === null ? (
        <Opening />
      ) : typeof sheet === 'string' ? (
        <FileTrouble path={path} place={place} kind={sheet} />
      ) : sheet.columns === 0 ? (
        <p className="lm-view-note">工作表为空。</p>
      ) : (
        <Grid key={at} sheet={sheet} />
      )}
      {notes.length > 0 ? <p className="lm-view-foot">{notes.join('')}</p> : null}
      {names.length > 1 ? (
        <div className="lm-sheet-tabs" role="tablist" aria-label="工作表">
          {names.map((name, one) => (
            <button key={one} type="button" role="tab" aria-selected={one === at} onClick={() => one !== at && turn(one)}>
              {name}
            </button>
          ))}
        </div>
      ) : null}
    </>
  )
}
