// 选模型：一个按钮，点开左边是各家，右边是它的模型，底下是思考强度。输入框、资料栏、新建窗口用同一个。
// 界面上是一件事，存的时候账号、模型、思考强度还是分开的。
import { useEffect, useRef, useState } from 'react'
import { AgentPickerModelRow } from '@/components/agent/AgentPickerModelRow'
import { AgentPickerRailTab } from '@/components/agent/AgentPickerRailTab'
import { NativeChatEffortSlider } from '@/components/native-chat/session/options/controls/NativeChatEffortSlider'
import { Command, CommandGroup, CommandInput, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { AgentSessionModelOption } from '../../../../shared/agent-session/options/model-catalog/agent-session-model-option'
import { parseDshModelTuple } from '../../../../shared/agent-session/options/model-catalog/dsh-model-id'
import type { BotAgent } from '../../../../shared/bot-types'
import type { LumaModelService } from '../../../../shared/luma/luma-contract'
import { lumaAgentName, type LumaAccounts } from '../backend/accounts'
import { LUMA_AGENTS } from '../backend/agent-menu'
import { DEEPSEEK_OFFICIAL_PROVIDER, describeDshSelection, groupDshModels } from '../backend/dsh-model-groups'
import { KEYS_CHANGED, lumaKeys, lumaServices } from '../backend/luma-calls'
import { modelName } from '../backend/model-name'
import { useLumaModels } from '../backend/models'
import { LumaIcon } from '../icons'
import { showLumaPage } from '../state/view'
import { effortsOf } from './efforts'
import { LumaBrand } from './LumaBrand'
import { SavedMark } from './SavedMark'

/** `note`: how it stands, in a few words. `fix`: it can't be used before this is done, on 「连接」. */
type Standing = { note: string | null; fix: string | null }

function useDshAccess(): { deepseekKeyed: boolean; services: LumaModelService[] } {
  const [deepseekKeyed, setDeepseekKeyed] = useState(true)
  const [services, setServices] = useState<LumaModelService[]>([])

  useEffect(() => {
    let live = true
    const load = (): void => {
      lumaKeys.list().then(
        (keys) => {
          if (live) {
            setDeepseekKeyed(keys.find(({ provider }) => provider === 'deepseek')?.saved !== false)
          }
        },
        (error: unknown) => console.warn('[luma] keys could not be read', error)
      )
      if (lumaServices?.list) {
        lumaServices.list().then(
          (list) => {
            if (live) {
              setServices(list)
            }
          },
          () => {}
        )
      }
    }
    load()
    window.addEventListener(KEYS_CHANGED, load)
    return () => {
      live = false
      window.removeEventListener(KEYS_CHANGED, load)
    }
  }, [])

  return { deepseekKeyed, services }
}

/** Where each account stands. One still being checked can be picked, as Google may stay unchecked until its first chat. */
function standingFor(accounts: LumaAccounts, deepseekKeyed: boolean, agent: BotAgent): Standing {
  if (agent === 'claude' && !accounts.publicChoice?.claudeKeyed) {
    return accounts.publicChoice?.claudeAccount ? { note: '已登录', fix: null } : { note: '未登录', fix: '登录' }
  }
  if (agent === 'claude' || agent === 'dsh') {
    const saved = agent === 'claude' ? accounts.publicChoice?.claudeKeyed : deepseekKeyed
    return saved ? { note: '按用量收费', fix: null } : { note: '未填写密钥', fix: '未填写密钥' }
  }
  if (agent !== 'codex' && agent !== 'antigravity') {
    return { note: null, fix: null }
  }
  return {
    checking: { note: '检查中…', fix: null },
    in: { note: '已登录', fix: null },
    limited: { note: '额度已用完', fix: null },
    out: { note: '未登录', fix: '登录' },
    expired: { note: '登录已过期', fix: '重新登录' }
  }[accounts[agent].state]
}

/** `''` stands for 自动: no model is saved, and the account's own default holds. */
const valueOf = (agent: BotAgent, model: string | undefined): string => `${agent}/${model ?? ''}`

/** A service the owner added has no mark of its own: the first letter of the name they gave it. */
const Initial = ({ name }: { name: string }): React.JSX.Element => (
  <i className="lm-maker" data-letter="" aria-hidden>
    {[...name][0]}
  </i>
)

type Row = { id: string | undefined; label: string }
/** One account or model service, and all it has. */
type Place = { key: string; agent: BotAgent; name: string; note: string | null; icon: React.ReactNode; rows: Row[] }
const AUTO: Row = { id: undefined, label: '自动' }

function ModelList({
  choices,
  standingOf,
  deepseekKeyed,
  services,
  agent,
  model,
  onPick,
  onLeave
}: {
  choices: readonly BotAgent[]
  standingOf: (agent: BotAgent) => Standing
  deepseekKeyed: boolean
  services: readonly LumaModelService[]
  agent: BotAgent | undefined
  model: string | undefined
  onPick: (agent: BotAgent, model: string | undefined) => void
  onLeave: () => void
}): React.JSX.Element {
  const usable = (choice: BotAgent): boolean => choices.includes(choice) && !standingOf(choice).fix
  const hasDsh = choices.includes('dsh')
  const lists: Partial<Record<BotAgent, readonly AgentSessionModelOption[]>> = {
    codex: useLumaModels(usable('codex') ? 'codex' : null),
    antigravity: useLumaModels(usable('antigravity') ? 'antigravity' : null),
    claude: useLumaModels(usable('claude') ? 'claude' : null)
  }
  const dsh = groupDshModels(
    useLumaModels(hasDsh && (deepseekKeyed || services.some(({ hasKey, models }) => hasKey && models.length > 0)) ? 'dsh' : null),
    services
  )
  const provider =
    agent === 'dsh' && model ? (parseDshModelTuple(model)?.[0] ?? DEEPSEEK_OFFICIAL_PROVIDER) : DEEPSEEK_OFFICIAL_PROVIDER
  const rowsOf = (of: BotAgent): Row[] => {
    const rows: Row[] =
      of === 'dsh' ? dsh.deepseekModels : (lists[of] ?? []).map(({ id, label }) => ({ id, label: modelName(of, id, label) }))
    // What is picked stays listed while its account has not said what it has.
    const unlisted =
      of === agent && model && provider === DEEPSEEK_OFFICIAL_PROVIDER && !rows.some(({ id }) => id === model)
        ? [{ id: model, label: modelName(of, model) }]
        : []
    return [AUTO, ...unlisted, ...rows]
  }
  const listed = choices.toSorted((a, b) => LUMA_AGENTS.indexOf(a) - LUMA_AGENTS.indexOf(b))
  const places: Place[] = [
    ...listed.filter(usable).map((of) => ({
      key: of,
      agent: of,
      name: lumaAgentName(of),
      note: standingOf(of).note,
      icon: <LumaBrand agent={of} />,
      rows: rowsOf(of)
    })),
    ...(hasDsh ? [...dsh.serviceGroups, ...dsh.otherGroups] : []).map((group) => ({
      key: `dsh/${group.provider}`,
      agent: 'dsh' as const,
      name: group.name,
      note: null,
      icon: <Initial name={group.name} />,
      rows: group.models
    }))
  ]

  const now = agent ? valueOf(agent, model) : ''
  const [browsed, setBrowsed] = useState<string | undefined>(
    provider === DEEPSEEK_OFFICIAL_PROVIDER ? agent : `dsh/${provider}`
  )
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(now)
  const place = places.find(({ key }) => key === browsed) ?? places.find((one) => one.agent === agent) ?? places[0]
  const words = query.trim().toLowerCase()
  const shown = words
    ? places
        .map((one) => ({ ...one, rows: one.rows.filter(({ label }) => `${one.name} ${label}`.toLowerCase().includes(words)) }))
        .filter(({ rows }) => rows.length > 0)
    : place
      ? [place]
      : []

  // The one that holds now is in sight when a long list opens.
  const list = useRef<HTMLDivElement>(null)
  const rowCount = place?.rows.length
  useEffect(() => {
    list.current?.querySelector('[data-current="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [place?.key, rowCount])

  const browse = (one: Place): void => {
    setBrowsed(one.key)
    const holds = one.rows.some(({ id }) => valueOf(one.agent, id) === now)
    setActive(holds ? now : valueOf(one.agent, one.rows[0]?.id))
  }

  return (
    <Command
      label="模型"
      surface="menu"
      density="switcher"
      shouldFilter={false}
      value={active}
      onValueChange={setActive}
    >
      <CommandInput variant="switcher" placeholder="搜索模型" value={query} onValueChange={setQuery} />
      <div className="lm-model-body">
        {words ? null : (
          <div
            role="tablist"
            aria-orientation="vertical"
            aria-label="模型来源"
            className="lm-model-rail"
            onKeyDown={(event) => {
              if (event.key === 'Escape' || event.key === 'Tab') {
                return
              }
              // The list would take these keys for its own.
              event.stopPropagation()
              const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
              if (step) {
                event.preventDefault()
                const tabs = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')]
                tabs.at((tabs.findIndex((tab) => tab === event.target) + step) % tabs.length)?.focus()
              }
            }}
          >
            {places.map((one) => (
              <AgentPickerRailTab
                key={one.key}
                label={one.name}
                selected={one === place}
                variant="switcher"
                onClick={() => browse(one)}
              >
                {one.icon}
              </AgentPickerRailTab>
            ))}
            {listed
              .filter((choice) => standingOf(choice).fix)
              .map((choice) => (
                <AgentPickerRailTab
                  key={choice}
                  label={`${lumaAgentName(choice)}：${standingOf(choice).note}，前往连接`}
                  selected={false}
                  missing
                  onClick={() => {
                    onLeave()
                    showLumaPage({ kind: 'links', tab: 'accounts' })
                  }}
                >
                  <LumaBrand agent={choice} />
                </AgentPickerRailTab>
              ))}
          </div>
        )}
        <CommandList ref={list} label="模型">
          {shown.map((one) => (
            <CommandGroup key={one.key} heading={one.note ? `${one.name} · ${one.note}` : one.name}>
              {one.rows.map(({ id, label }) => {
                const value = valueOf(one.agent, id)
                return (
                  <AgentPickerModelRow
                    key={value}
                    value={value}
                    label={label}
                    current={value === now}
                    onSelect={() => {
                      if (value !== now) {
                        onPick(one.agent, id)
                      }
                    }}
                  />
                )
              })}
              {!words && one.rows.every(({ id }) => id === undefined) ? <p>暂未加载其他模型，请使用自动选择</p> : null}
            </CommandGroup>
          ))}
          {shown.length === 0 ? <p>{words ? '没有找到模型' : '暂无可用模型'}</p> : null}
        </CommandList>
      </div>
    </Command>
  )
}

/** Account, model and how hard it thinks as one choice. DSH models are grouped by service rather than all under DeepSeek. */
export function BotModel({
  choices,
  accounts,
  agent,
  model,
  effort,
  savedSeq,
  look = 'line',
  onPick,
  onEffort
}: {
  choices: readonly BotAgent[]
  accounts: LumaAccounts
  agent: BotAgent | undefined
  model: string | undefined
  effort?: string | undefined
  savedSeq?: number | undefined
  /** `line`: a whole row of a card. `box`: in the message box, the model without its service. */
  look?: 'line' | 'box'
  onPick: (agent: BotAgent, model: string | undefined) => void
  /** Left out where only the model is asked. */
  onEffort?: (effort: string | undefined) => unknown
}): React.JSX.Element {
  const { deepseekKeyed, services } = useDshAccess()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const models = useLumaModels(agent ?? null, model)
  const standingOf = (choice: BotAgent): Standing => standingFor(accounts, deepseekKeyed, choice)

  const dsh = agent === 'dsh' ? describeDshSelection(model, models, services, deepseekKeyed) : null
  const standing = agent && !dsh ? standingOf(agent) : null
  const warning = dsh ? dsh.warning : standing?.fix ? standing.note : null
  const name =
    dsh?.name ?? (agent && model ? modelName(agent, model, models.find(({ id }) => id === model)?.label) : '自动')
  const whole = dsh?.shown ?? (agent ? `${lumaAgentName(agent)} ${name}` : name)
  const levels = onEffort && agent ? effortsOf(models, model, effort) : null
  const level = levels?.value ? levels.shown : null
  const said = `模型：${whole}${level ? `，思考强度：${level}` : ''}${warning ? `，${warning}` : ''}`

  const setEffort = async (next: string): Promise<void> => {
    setBusy(true)
    try {
      await onEffort?.(next || undefined)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={look === 'box' ? 'lm-box-pick' : 'lm-bot-line'}
          aria-label={said}
          title={look === 'box' ? said : undefined}
          data-bad={look === 'box' && warning ? '' : undefined}
        >
          {look === 'line' ? (
            <span className="lm-line-label">
              模型
              <SavedMark seq={savedSeq} className="lm-saved-inline" />
            </span>
          ) : null}
          {!agent ? null : !dsh || dsh.isDeepSeek ? <LumaBrand agent={agent} /> : <Initial name={whole} />}
          <em data-value="">
            {look === 'box' && model ? name : whole}
            {warning && look === 'line' ? <small>{warning}</small> : null}
          </em>
          {level ? <b>{level}</b> : null}
          <LumaIcon name="down" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="lm-menu lm-models" align="end" sideOffset={6} collisionPadding={12} aria-label="选择模型">
        {warning ? <p>{`${whole}：${warning}`}</p> : null}
        <ModelList
          choices={choices}
          standingOf={standingOf}
          deepseekKeyed={deepseekKeyed}
          services={services}
          agent={agent}
          model={model}
          onPick={onPick}
          onLeave={() => setOpen(false)}
        />
        {levels && levels.choices.length > 0 ? (
          <div className="lm-model-effort">
            <span>思考强度</span>
            <NativeChatEffortSlider
              stops={[{ value: '', label: '自动' }, ...levels.choices.map(({ value, words }) => ({ value, label: words }))]}
              value={levels.value}
              onValueChange={(next) => void setEffort(next)}
              ariaLabel="思考强度"
              labelSizers={['自动', ...levels.choices.map(({ words }) => words)]}
              busy={busy}
            />
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  )
}
