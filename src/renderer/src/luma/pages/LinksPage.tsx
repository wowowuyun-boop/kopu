import { useState } from 'react'
import type { Bot } from '../../../../shared/bot-types'
import { ACCOUNT_CONNECTORS, connectorAdded } from '@/components/bots/bot-connectors'
import { LumaAvatar } from '../bots/LumaAvatar'
import { LumaIcon } from '../icons'
import { showLumaPage, useLumaView } from '../state/view'
import { Accounts } from './Accounts'
import { ConnectorDetail } from './ConnectorDetail'
import { ConnectorTools } from './ConnectorTools'
import { DeviceCodeModal } from './DeviceCodeModal'
import { LumaPageFrame, type LumaPageProps } from './LumaPageFrame'
import { useConnections } from './use-connections'

const TABS = [
  [undefined, '应用'],
  ['accounts', '模型账号']
] as const

/** 连接页：应用与模型账号各一个标签，点开一个应用看详情。 */
export function LinksPage({ bots }: LumaPageProps): React.JSX.Element {
  const { page } = useLumaView()
  const { tab, app } = page.kind === 'links' ? page : {}
  const [words, setWords] = useState('')
  const connections = useConnections()
  const opened = app ? connections.list.find(({ key }) => key === app) : undefined
  const accounts = tab === 'accounts'
  return (
    <LumaPageFrame
      title="连接"
      wide={!accounts}
      onBack={opened ? () => showLumaPage({ kind: 'links' }) : undefined}
      tools={
        accounts || opened ? null : (
          <label className="lm-search-box">
            <LumaIcon name="search" />
            <input
              value={words}
              placeholder="搜索应用"
              aria-label="搜索应用"
              onChange={(event) => setWords(event.target.value)}
            />
          </label>
        )
      }
      top={
        opened ? null : (
          <div className="lm-link-tabs" role="tablist" aria-label="连接">
            {TABS.map(([id, name]) => (
              <button
                key={name}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => showLumaPage({ kind: 'links', ...(id ? { tab: id } : {}) })}
              >
                {name}
              </button>
            ))}
          </div>
        )
      }
    >
      {/* Kept while the other tab shows, so a sign-in under way goes on. */}
      <div className="lm-link-accounts" hidden={!accounts}>
        <Accounts />
      </div>
      {connections.code ? (
        <DeviceCodeModal code={connections.code} onOpen={connections.reopen} onClose={connections.cancel} />
      ) : null}
      {accounts ? null : opened ? (
        <ConnectorDetail entry={opened} connections={connections} />
      ) : (
        <ConnectorTools connections={connections} words={words}>
          <BoundApps bots={bots} />
        </ConnectorTools>
      )}
    </LumaPageFrame>
  )
}

/** Apps linked to one Bot alone, as its own channel; shown only where there are any. */
function BoundApps({ bots }: { bots: readonly Bot[] }): React.JSX.Element | null {
  const apps = bots.flatMap((bot) =>
    ACCOUNT_CONNECTORS.filter(({ id }) => connectorAdded(bot, id)).map((app) => ({ bot, app }))
  )
  return apps.length === 0 ? null : (
    <section>
      <h3>单个 Bot 绑定的应用</h3>
      <div className="lm-link-list">
        {apps.map(({ bot, app }) => (
          <div key={`${bot.id}:${app.id}`} className="lm-link-row">
            <LumaAvatar bot={bot} size={40} />
            <span className="lm-link-words">
              <b>{app.label}</b>
              <small>仅供{bot.name}使用</small>
            </span>
            <em className="lm-link-state">已连接</em>
          </div>
        ))}
      </div>
    </section>
  )
}
