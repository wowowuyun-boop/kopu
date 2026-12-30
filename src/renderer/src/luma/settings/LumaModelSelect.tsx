import { useEffect, useState } from 'react'
import * as DropdownMenu from 'radix-ui/dropdown-menu'
import type { BotAgent } from '../../../../shared/bot-types'
import type { LumaModelService } from '../../../../shared/luma/luma-contract'
import { describeDshSelection, groupDshModels } from '../backend/dsh-model-groups'
import { KEYS_CHANGED, lumaKeys, lumaServices } from '../backend/luma-calls'
import { modelName } from '../backend/model-name'
import { useLumaModels } from '../backend/models'
import { LumaBrand } from '../bots/LumaBrand'
import { LumaChoice, LumaPick } from '../shell/LumaPick'

/** The models this account can use, as the backend lists them; 自动 follows the account's own default. */
export function LumaModelSelect({
  agent,
  value,
  onChange,
  label
}: {
  agent: BotAgent
  value: string | undefined
  onChange: (model: string | undefined) => void
  label: string
}): React.JSX.Element {
  const models = useLumaModels(agent)
  const [deepseekKeyed, setDeepseekKeyed] = useState(true)
  const [services, setServices] = useState<LumaModelService[]>([])

  useEffect(() => {
    if (agent !== 'dsh') {
      return
    }
    let live = true
    const load = (): void => {
      lumaKeys.list().then(
        (keys) => live && setDeepseekKeyed(keys.find(({ provider }) => provider === 'deepseek')?.saved !== false),
        () => {}
      )
      if (lumaServices?.list) {
        lumaServices.list().then((list) => live && setServices(list), () => {})
      }
    }
    load()
    window.addEventListener(KEYS_CHANGED, load)
    return () => {
      live = false
      window.removeEventListener(KEYS_CHANGED, load)
    }
  }, [agent])

  if (agent === 'dsh') {
    const { deepseekModels, serviceGroups, otherGroups } = groupDshModels(models, services)
    const selection = describeDshSelection(value, models, services, deepseekKeyed)
    return (
      <LumaPick
        name={label}
        icon={selection.isDeepSeek ? <LumaBrand agent="dsh" /> : null}
        shown={value ? selection.shown : '自动'}
        warning={value ? selection.warning : null}
        value={value ?? ''}
        onPick={(next) => onChange(next || undefined)}
      >
        <LumaChoice value="" words="自动" />
        {value && selection.unavailable ? (
          <LumaChoice value={value} words={selection.shown} note={selection.warning ?? '模型不可用'} />
        ) : null}
        {deepseekKeyed && deepseekModels.length > 0 ? (
          <DropdownMenu.Group aria-label="DeepSeek">
            <DropdownMenu.Label>DeepSeek</DropdownMenu.Label>
            {deepseekModels.map((model) => (
              <LumaChoice key={model.id} value={model.id} words={model.label} />
            ))}
          </DropdownMenu.Group>
        ) : null}
        {[...serviceGroups, ...otherGroups].map((group) => (
          <DropdownMenu.Group key={group.provider} aria-label={group.name}>
            <DropdownMenu.Label>{group.name}</DropdownMenu.Label>
            {group.models.map((model) => (
              <LumaChoice key={model.id} value={model.id} words={model.label} />
            ))}
          </DropdownMenu.Group>
        ))}
      </LumaPick>
    )
  }

  const saved = models.find(({ id }) => id === value)
  return (
    <LumaPick
      name={label}
      icon={<LumaBrand agent={agent} />}
      shown={value ? modelName(agent, value, saved?.label) : '自动'}
      value={value ?? ''}
      onPick={(next) => onChange(next || undefined)}
    >
      <LumaChoice value="" words="自动" />
      {value && !saved ? <LumaChoice value={value} words={modelName(agent, value)} /> : null}
      {models.map((model) => (
        <LumaChoice key={model.id} value={model.id} words={modelName(agent, model.id, model.label)} />
      ))}
    </LumaPick>
  )
}
