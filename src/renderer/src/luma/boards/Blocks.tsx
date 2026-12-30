import { useState } from 'react'
import {
  aggregate,
  display,
  fieldsOf,
  filled,
  reckon,
  selectedRows,
  type Row,
  type Block
} from '../../../../shared/luma/pages'

export type Actions = { edit: (row: Row) => void; save: (row: Row) => void }
export function Grid({
  rows,
  columns,
  edit,
  save
}: { rows: Row[]; columns: string[] } & Actions): React.JSX.Element {
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState({ field: '', order: 1 })
  const visible = rows.filter((row) =>
    columns.some((c) =>
      String(row[c] ?? '')
        .toLocaleLowerCase()
        .includes(query.trim().toLocaleLowerCase())
    )
  )
  const { field, order } = sort
  const numeric = new Set(columns.filter((c) => rows.some((row) => typeof row[c] === 'number')))
  const ticked = new Set(columns.filter((c) => rows.some((row) => typeof row[c] === 'boolean')))
  if (field)
    visible.sort((a, b) => {
      const x = a[field],
        y = b[field]
      return (
        order *
        (typeof x === 'number' && typeof y === 'number'
          ? x - y
          : String(x ?? '').localeCompare(String(y ?? ''), 'zh', { numeric: true }))
      )
    })
  return (
    <div className="lm-board-grid">
      <input
        type="search"
        aria-label="筛选"
        placeholder="筛选表格"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div>
        <table>
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c} data-num={numeric.has(c) || undefined}>
                  <button
                    type="button"
                    onClick={() => setSort({ field: c, order: field === c ? -order : 1 })}
                  >
                    {c} {field === c ? (order === 1 ? '↑' : '↓') : ''}
                  </button>
                </th>
              ))}
              <th />
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => (
              <tr key={row.id}>
                {columns.map((c) => (
                  <td key={c} data-num={numeric.has(c) || undefined}>
                    {ticked.has(c) && typeof (row[c] ?? false) === 'boolean' ? (
                      <input
                        aria-label={c}
                        type="checkbox"
                        checked={row[c] === true}
                        onChange={(e) => save({ id: row.id, [c]: e.target.checked })}
                      />
                    ) : (
                      <button type="button" onClick={() => edit(row)}>
                        {display(row[c]) || '—'}
                      </button>
                    )}
                  </td>
                ))}
                <td>
                  <button type="button" onClick={() => edit(row)}>
                    编辑
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!visible.length ? <small>没有符合的记录</small> : null}
    </div>
  )
}

export function Part({
  block: b,
  rows: all,
  ...actions
}: { block: Block; rows: Row[] } & Actions): React.JSX.Element {
  const rows = selectedRows(all, b.where)
  const columns = (b.columns ?? fieldsOf(all)).filter((k) => k !== 'id')
  const { type, title, group, check } = b
  const { value, total } = reckon(all, b)
  const groups = new Map<string, Row[]>()
  if (group)
    for (const row of rows) {
      const key = display(row[group]) || '未填'
      const bucket = groups.get(key) ?? []
      bucket.push(row)
      groups.set(key, bucket)
    }
  const series = Array.from(groups, ([label, items]) => ({ label, n: aggregate(items, b) }))
  const max = Math.max(...series.map((d) => Math.abs(d.n) || 0)) || 1
  return (
    <section data-part={type}>
      {title ? <h3>{title}</h3> : null}
      {type === 'big' || type === 'small' || type === 'progress' ? (
        <>
          <strong>
            {display(value)}
            {b.unit ? <small> {b.unit}</small> : null}
            {type === 'progress' && total !== null ? <small> / {display(total)}</small> : null}
          </strong>
          {type === 'progress' && total !== null ? <progress value={value || 0} max={total} /> : null}
        </>
      ) : null}
      {type === 'table' ? <Grid rows={rows} columns={columns} {...actions} /> : null}
      {type === 'list'
        ? rows.map((row) => (
            <div key={row.id} className="lm-board-task">
              {check ? (
                <input
                  type="checkbox"
                  aria-label={check}
                  checked={row[check] === true}
                  onChange={(e) => actions.save({ id: row.id, [check]: e.target.checked })}
                />
              ) : null}
              <button type="button" onClick={() => actions.edit(row)}>
                {columns
                  .filter((k) => k !== check)
                  .map((k) => display(row[k]))
                  .filter(Boolean)
                  .join(' · ') || '—'}
              </button>
            </div>
          ))
        : null}
      {type === 'bars' || type === 'groups' ? (
        <div className="lm-board-series">
          {series.map(({ label, n }) => (
            <div key={label}>
              <span>{label}</span>
              <i
                style={
                  type === 'bars'
                    ? { height: ((Math.abs(n) || 0) / max) * 90 }
                    : { width: ((Math.abs(n) || 0) / max) * 100 + '%' }
                }
              />
              <b>
                {display(n)}
                {b.unit}
              </b>
            </div>
          ))}
        </div>
      ) : null}
      {b.text ? <p>{filled(b.text, all)}</p> : null}
    </section>
  )
}
