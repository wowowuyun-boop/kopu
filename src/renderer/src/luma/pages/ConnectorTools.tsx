// 「连接」页的应用列表：已连接的在最上面，其次是可直接连接的，最后是由 Composio 保管登录的更多应用。
import { useState } from 'react'
import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { LumaIcon } from '../icons'
import { showLumaPage } from '../state/view'
import { findConnections, isLost, nameAtEnd, nameIn, type Connection } from './connection-entries'
import { ConnectorIcon } from './ConnectorIcon'
import { COMPOSIO_DASHBOARD_URL } from './connector-tools'
import { CustomAddressModal } from './CustomAddressModal'
import { openBrowserPage, type Connections } from './use-connections'

const open = ({ key }: Connection): void => showLumaPage({ kind: 'links', app: key })

export const ConnectorLogo = ({ entry, big }: { entry: Connection; big?: boolean }): React.JSX.Element => (
  <span className="lm-link-logo" data-big={big ? '' : undefined}>
    <ConnectorIcon brand={entry.brand} />
  </span>
)

export const Spinner = (): React.JSX.Element => <i className="lm-link-spin" aria-hidden />

/** Asks first, then disconnects; false when the owner thought better of it or it did not work. */
export function useDisconnect({ disconnect }: Connections): (entry: Connection) => Promise<boolean> {
  const confirm = useConfirmationDialog()
  return async ({ server, name, via }) => {
    const sure =
      server !== undefined &&
      (await confirm({
        title: via === 'hub' ? '断开 Composio？' : `断开${nameAtEnd(name)}？`,
        description:
          via === 'hub'
            ? '断开后，所有通过 Composio 连接的应用将停止使用。'
            : `断开后，所有 Bot 将无法使用${nameAtEnd(name)}。${via === 'custom' ? '' : `${nameIn(name).trimStart()}中的内容不受影响。`}`,
        confirmLabel: '断开',
        confirmVariant: 'destructive'
      }))
    return sure && server ? disconnect(server, name) : false
  }
}

/** The one line under the name: what it does, or what is going on with it. */
function Line({ entry }: { entry: Connection }): React.JSX.Element {
  switch (entry.state) {
    case 'waiting':
      return <small data-wait="">请在浏览器中完成授权</small>
    case 'starting':
      return <small>正在连接…</small>
    case 'failed':
      return (
        <small data-bad="" role="alert">
          {entry.error}
        </small>
      )
    default:
      return (
        <small>
          {entry.unsure === 'asking'
            ? '正在查询连接状态…'
            : entry.unsure
              ? '暂时无法确认连接状态'
              : entry.account
                ? entry.account
              : entry.linked && entry.via === 'hub'
                ? '通过 Composio 连接'
                : entry.purpose}
        </small>
      )
  }
}

export function ConnectorTools({
  connections,
  words,
  children
}: {
  connections: Connections
  words: string
  children?: React.ReactNode
}): React.JSX.Element {
  const { list, hub, loaded, failed, reload, removing, connect, cancel, hubState, hubError, reconnectHub } = connections
  const [adding, setAdding] = useState(false)
  const askDisconnect = useDisconnect(connections)
  if (!loaded || (failed && list.every(({ server }) => !server))) {
    return (
      <p className="lm-link-none" role="status">
        {loaded ? '加载失败。' : '正在加载…'}
        {loaded ? (
          <button type="button" className="lm-link-more" onClick={reload}>
            重试
          </button>
        ) : null}
      </p>
    )
  }
  const found = findConnections(list, words)
  const linked = found
    .filter((entry) => entry.linked)
    .toSorted((a, b) => Number(b.state === 'expired') - Number(a.state === 'expired'))
  const direct = found.filter((entry) => !entry.linked && entry.via !== 'hub')
  const more = found.filter((entry) => !entry.linked && entry.via === 'hub')
  const hubLost = hub !== undefined && isLost(hub)
  const hubEntry = list.find(({ via }) => via === 'hub')

  const row = (entry: Connection): React.JSX.Element => {
    const busy = entry.state === 'waiting' || entry.state === 'starting'
    return (
      <div key={entry.key} className="lm-link-row">
        <button type="button" className="lm-link-hit" aria-label={`${entry.name}，查看详情`} onClick={() => open(entry)} />
        <ConnectorLogo entry={entry} />
        <span className="lm-link-words">
          <b>{entry.name}</b>
          <Line entry={entry} />
        </span>
        <span className="lm-link-status">
          {busy ? (
            <Spinner />
          ) : entry.state === 'failed' ? null : (
            <em className="lm-link-state" data-lost={entry.state === 'expired' ? '' : undefined}>
              {entry.state === 'expired' ? '登录已过期' : '已连接'}
            </em>
          )}
        </span>
        <span className="lm-link-do">
          {busy ? (
            <button type="button" className="lm-pill" onClick={cancel}>
              取消
            </button>
          ) : entry.state !== 'on' ? (
            <button type="button" className="lm-pill" data-yes="" onClick={() => connect(entry)}>
              {entry.state === 'failed' ? '重试' : '重新登录'}
            </button>
          ) : entry.via === 'hub' ? (
            <button type="button" className="lm-pill" onClick={() => openBrowserPage(COMPOSIO_DASHBOARD_URL)}>
              管理
            </button>
          ) : (
            <button
              type="button"
              className="lm-pill"
              disabled={removing !== null}
              onClick={() => void askDisconnect(entry)}
            >
              {removing === entry.server?.id ? '断开中…' : '断开'}
            </button>
          )}
        </span>
        <LumaIcon name="right" />
      </div>
    )
  }

  const card = (entry: Connection): React.JSX.Element => {
    const busy = entry.state === 'waiting' || entry.state === 'starting'
    return (
      <div key={entry.key} className="lm-link-card" data-wait={entry.state === 'waiting' ? '' : undefined}>
        <button type="button" className="lm-link-hit" aria-label={`${entry.name}，查看详情`} onClick={() => open(entry)} />
        <ConnectorLogo entry={entry} />
        <span className="lm-link-words">
          <b>{entry.name}</b>
          <Line entry={entry} />
        </span>
        <span className="lm-link-do">
          {busy ? <Spinner /> : null}
          <button type="button" className="lm-pill" onClick={busy ? cancel : () => connect(entry)}>
            {busy ? '取消' : entry.state === 'failed' ? '重试' : '连接'}
          </button>
        </span>
      </div>
    )
  }

  return (
    <div className="lm-link">
      {found.length === 0 ? (
        <div className="lm-link-none">
          <b>未找到“{words.trim()}”</b>
          <p>
            请尝试其他名称，或
            <button type="button" className="lm-link-more" onClick={() => setAdding(true)}>
              添加自定义地址
            </button>
          </p>
        </div>
      ) : null}
      {linked.length > 0 ? (
        <section>
          <h3>
            已连接<small>{linked.length}</small>
          </h3>
          <div className="lm-link-list">{linked.map(row)}</div>
        </section>
      ) : null}
      {direct.length > 0 ? (
        <section>
          <h3>可连接</h3>
          <div className="lm-link-grid">{direct.map(card)}</div>
        </section>
      ) : null}
      {more.length > 0 || (hub && !words.trim()) ? (
        <section>
          <h3>
            更多应用
            {hub ? (
              <span>
                <button type="button" className="lm-link-more" onClick={() => openBrowserPage(COMPOSIO_DASHBOARD_URL)}>
                  在 Composio 中管理
                </button>
                <button
                  type="button"
                  className="lm-link-more"
                  disabled={removing !== null}
                  onClick={() => hubEntry && void askDisconnect(hubEntry)}
                >
                  断开 Composio
                </button>
              </span>
            ) : null}
          </h3>
          <p>以下应用通过第三方服务 Composio 连接，登录信息由 Composio 保管。</p>
          {hubLost || hubState || hubError ? (
            <div className="lm-link-bar" data-bad={hubError ? '' : undefined} role="status">
              {hubState ? <Spinner /> : null}
              <span>
                {hubState
                  ? '请在浏览器中登录 Composio 并完成授权'
                  : hubError
                    ? `连接失败。${hubError}`
                    : 'Composio 登录已过期，重新登录后可继续使用已连接的应用。'}
              </span>
              <button
                type="button"
                className="lm-pill"
                data-yes={hubState ? undefined : ''}
                onClick={hubState ? cancel : reconnectHub}
              >
                {hubState ? '取消' : '重新登录'}
              </button>
            </div>
          ) : null}
          <div className="lm-link-grid">{more.map(card)}</div>
        </section>
      ) : null}
      {words.trim() ? null : (
        <>
          {children}
          <p className="lm-link-foot">
            未列出所需应用？
            <button type="button" className="lm-link-more" onClick={() => setAdding(true)}>
              添加自定义地址
            </button>
          </p>
        </>
      )}
      {adding ? <CustomAddressModal onAdd={connections.addCustom} onClose={() => setAdding(false)} /> : null}
    </div>
  )
}
