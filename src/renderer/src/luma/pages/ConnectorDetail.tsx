// 一个应用的详情：连接信息、读取与修改各按什么规则。
import { showLumaPage } from '../state/view'
import { nameAtEnd, nameIn, type Connection } from './connection-entries'
import { ConnectorLogo, Spinner, useDisconnect } from './ConnectorTools'
import { COMPOSIO_DASHBOARD_URL } from './connector-tools'
import { openBrowserPage, type Connections } from './use-connections'

const STATE_WORDS = { off: '未连接', starting: '正在连接…', waiting: '等待授权', failed: '连接失败' } as const

/** GitHub's own words, as what it was let into is wider than most. */
const ON_GITHUB = '仓库、议题和合并请求'

export function ConnectorDetail({
  entry,
  connections
}: {
  entry: Connection
  connections: Connections
}): React.JSX.Element {
  const { connect, cancel, reopen, canReopen, removing } = connections
  const askDisconnect = useDisconnect(connections)
  const { name, state, linked, via, server } = entry
  const github = entry.brand === 'github'
  const settled = state === 'on' || state === 'expired'
  const leave = async (): Promise<void> => {
    // A custom address has no row left to go back to.
    if ((await askDisconnect(entry)) && via === 'custom') {
      showLumaPage({ kind: 'links' })
    }
  }
  return (
    <div className="lm-link lm-link-one">
      <header>
        <ConnectorLogo entry={entry} big />
        <span className="lm-link-words">
          <b>{name}</b>
          <small>{entry.purpose}</small>
        </span>
        {via === 'hub' ? (
          linked && settled ? (
            <button type="button" className="lm-pill" onClick={() => openBrowserPage(COMPOSIO_DASHBOARD_URL)}>
              前往 Composio 断开
            </button>
          ) : null
        ) : settled || (via === 'custom' && state === 'off') ? (
          <button type="button" className="lm-pill" disabled={removing !== null} onClick={() => void leave()}>
            {removing ? '断开中…' : linked ? '断开' : '移除'}
          </button>
        ) : null}
        {state === 'off' ? (
          <button type="button" className="lm-pill" data-yes="" onClick={() => connect(entry)}>
            连接
          </button>
        ) : null}
      </header>

      {state === 'waiting' || state === 'starting' ? (
        <div className="lm-link-bar" role="status">
          <Spinner />
          <span>{state === 'waiting' ? `请在浏览器中登录${nameIn(name)}并完成授权` : '正在连接…'}</span>
          {canReopen ? (
            <button type="button" className="lm-pill" onClick={reopen}>
              重新打开浏览器
            </button>
          ) : null}
          <button type="button" className="lm-pill" onClick={cancel}>
            取消
          </button>
        </div>
      ) : state === 'expired' || state === 'failed' ? (
        <div className="lm-link-bar" data-bad={state === 'failed' ? '' : undefined} role="alert">
          <span>
            {state === 'failed'
              ? `连接失败。${entry.error}`
              : `登录已过期，重新登录后 Bot 才能继续使用${nameAtEnd(name)}。`}
          </span>
          <button type="button" className="lm-pill" data-yes="" onClick={() => connect(entry)}>
            {state === 'failed' ? '重试' : '重新登录'}
          </button>
        </div>
      ) : null}

      <section>
        <h3>连接信息</h3>
        <dl className="lm-link-list">
          <div>
            <dt>状态</dt>
            <dd>
              {state === 'on' || state === 'expired' ? (
                <em className="lm-link-state" data-lost={state === 'expired' ? '' : undefined}>
                  {state === 'on' ? '已连接' : '登录已过期'}
                </em>
              ) : entry.unsure ? (
                entry.unsure === 'asking' ? '正在查询…' : '暂时无法确认'
              ) : (
                STATE_WORDS[state]
              )}
            </dd>
          </div>
          {entry.account ? (
            <div>
              <dt>账号</dt>
              <dd>{entry.account}</dd>
            </div>
          ) : null}
          <div>
            <dt>连接方式</dt>
            <dd>
              {via === 'hub'
                ? '通过 Composio 连接，登录信息由 Composio 保管'
                : via === 'custom'
                  ? `自定义地址：${server?.detail ?? ''}`
                  : `直接连接${nameIn(name)}官方服务`}
            </dd>
          </div>
        </dl>
      </section>

      <section>
        <h3>操作权限</h3>
        <dl className="lm-link-list" data-ends="">
          <div>
            <dt>{github ? `读取${ON_GITHUB}` : '查找和读取内容'}</dt>
            <dd>直接进行</dd>
          </div>
          <div>
            <dt>{github ? `新建和修改${ON_GITHUB}` : '新建和修改内容'}</dt>
            <dd>{github ? '按 Bot 的权限执行' : '直接进行'}</dd>
          </div>
          {github ? null : (
            <div>
              <dt>发送、评论、邀请和删除</dt>
              <dd>按 Bot 的权限执行</dd>
            </div>
          )}
          {github && via === 'direct' ? (
            <div>
              <dt>授权范围</dt>
              <dd>repo，包含公开和私有仓库</dd>
            </div>
          ) : null}
        </dl>
        <p className="lm-link-foot">「完全权限」的 Bot 直接执行，其他权限的 Bot 每次操作前询问。</p>
      </section>
    </div>
  )
}
