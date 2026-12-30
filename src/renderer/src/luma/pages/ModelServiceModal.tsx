// Add/edit modal for Lumako third-party model services, reusing existing Lumako modal and form controls.
import { useEffect, useId, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { toast } from 'sonner'
import type { LumaModelService, LumaModelServiceModel } from '../../../../shared/luma/luma-contract'
import {
  findModelServicePreset,
  LUMA_MAX_SERVICE_MODELS,
  LUMA_MODEL_SERVICE_PRESETS,
  type LumaModelServicePresetId
} from '../../../../shared/luma/model-service-presets'
import { lumaServices } from '../backend/luma-calls'
import { lumaErrorWords } from '../bots/bot-actions'
import { LumaChoice, LumaPick } from '../shell/LumaPick'

type ChoiceKind = LumaModelServicePresetId | 'custom'

export type ModelServiceModalProps = {
  service?: LumaModelService | undefined
  existingIds: readonly string[]
  onClose: () => void
  onSaved: (services: LumaModelService[]) => void
}

function initialChoice(service: LumaModelService | undefined, existingIds: readonly string[]): ChoiceKind {
  if (service) {
    return findModelServicePreset(service.id)?.id ?? 'custom'
  }
  const unused = LUMA_MODEL_SERVICE_PRESETS.find((preset) => !existingIds.includes(preset.id))
  return unused?.id ?? 'custom'
}

function mergeAvailableModels(
  fetched: readonly LumaModelServiceModel[],
  selected: readonly LumaModelServiceModel[]
): LumaModelServiceModel[] {
  const seen = new Set(fetched.map((m) => m.id))
  const extras = selected.filter((m) => !seen.has(m.id))
  return [...extras, ...fetched]
}

export function ModelServiceModal({
  service,
  existingIds,
  onClose,
  onSaved
}: ModelServiceModalProps): React.JSX.Element {
  const isEdit = service !== undefined
  const titleId = useId()
  const [choice, setChoice] = useState<ChoiceKind>(() => initialChoice(service, existingIds))
  const initialPreset = choice === 'custom' ? undefined : findModelServicePreset(choice)
  const [name, setName] = useState(service?.name ?? initialPreset?.name ?? '')
  const [baseUrl, setBaseUrl] = useState(service?.baseUrl ?? initialPreset?.baseUrl ?? '')
  const [key, setKey] = useState('')
  const [available, setAvailable] = useState<LumaModelServiceModel[]>(service?.models ?? [])
  const [selected, setSelected] = useState<LumaModelServiceModel[]>(service?.models ?? [])
  const [filter, setFilter] = useState('')
  const [probing, setProbing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [probed, setProbed] = useState(false)
  const [wrong, setWrong] = useState('')

  const preset = choice === 'custom' ? undefined : findModelServicePreset(choice)
  const busy = probing || saving
  const selectedIds = useMemo(() => new Set(selected.map((m) => m.id)), [selected])

  const filteredModels = useMemo(() => {
    const q = filter.trim().toLowerCase()
    if (!q) {
      return available
    }
    return available.filter(
      (model) => model.name.toLowerCase().includes(q) || model.id.toLowerCase().includes(q)
    )
  }, [available, filter])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !event.isComposing && !busy) {
        event.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [busy, onClose])

  const pickChoice = (next: string): void => {
    const kind = (next === 'custom' ? 'custom' : findModelServicePreset(next)?.id) ?? 'custom'
    setChoice(kind)
    const picked = kind === 'custom' ? undefined : findModelServicePreset(kind)
    setName(picked ? picked.name : '')
    setBaseUrl(picked ? picked.baseUrl : '')
    setAvailable([])
    setSelected([])
    setFilter('')
    setProbed(false)
    setWrong('')
  }

  const probe = async (): Promise<void> => {
    if (busy) {
      return
    }
    setProbing(true)
    setWrong('')
    try {
      const models = await lumaServices.probe({
        ...(isEdit ? { id: service.id } : {}),
        baseUrl: preset ? preset.baseUrl : baseUrl.trim(),
        ...(key.trim() ? { key: key.trim() } : {})
      })
      setAvailable(mergeAvailableModels(models, selected))
      setProbed(true)
      if (models.length === 0) {
        setWrong('未获取到可用的对话模型。')
      }
    } catch (error) {
      setWrong(lumaErrorWords(error))
    } finally {
      setProbing(false)
    }
  }

  const toggleModel = (model: LumaModelServiceModel): void => {
    setWrong('')
    setSelected((now) => {
      if (now.some((item) => item.id === model.id)) {
        return now.filter((item) => item.id !== model.id)
      }
      if (now.length >= LUMA_MAX_SERVICE_MODELS) {
        return now
      }
      return [...now, model]
    })
  }

  const save = async (): Promise<void> => {
    if (busy || selected.length === 0) {
      return
    }
    setSaving(true)
    setWrong('')
    try {
      const services = await lumaServices.save({
        ...(isEdit ? { id: service.id } : {}),
        preset: choice,
        name: (preset ? preset.name : name).trim(),
        baseUrl: (preset ? preset.baseUrl : baseUrl).trim(),
        ...(key.trim() ? { key: key.trim() } : {}),
        models: selected
      })
      toast.success('模型服务已保存')
      onSaved(services)
      onClose()
    } catch (error) {
      setWrong(lumaErrorWords(error))
    } finally {
      setSaving(false)
    }
  }

  const canProbe =
    !busy &&
    Boolean((preset ? preset.baseUrl : baseUrl).trim()) &&
    (isEdit || Boolean(key.trim()))
  const canSave =
    !busy &&
    Boolean((preset ? preset.name : name).trim()) &&
    Boolean((preset ? preset.baseUrl : baseUrl).trim()) &&
    (isEdit || Boolean(key.trim())) &&
    selected.length > 0 &&
    selected.length <= LUMA_MAX_SERVICE_MODELS

  const modal = (
    <>
      <button
        type="button"
        className="lm-veil"
        data-state="open"
        aria-label="关闭模型服务设置"
        tabIndex={-1}
        onClick={() => !busy && onClose()}
      />
      <div className="lm-modal-wrap">
        <div
          className="lm-modal"
          data-state="open"
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
        >
          <h2 id={titleId} className="lm-modal-title">
            {isEdit ? '编辑模型服务' : '添加模型服务'}
          </h2>
          <form
            className="lm-modal-form gap-3"
            onSubmit={(event) => {
              event.preventDefault()
              void save()
            }}
          >
            {!isEdit ? (
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm shrink-0">服务平台</span>
                <LumaPick
                  name="服务平台"
                  shown={preset ? preset.name : '自定义'}
                  value={choice}
                  onPick={pickChoice}
                >
                  {LUMA_MODEL_SERVICE_PRESETS.map((item) => (
                    <LumaChoice
                      key={item.id}
                      value={item.id}
                      words={item.name}
                      note={existingIds.includes(item.id) ? '已添加' : undefined}
                    />
                  ))}
                  <LumaChoice value="custom" words="自定义" />
                </LumaPick>
              </div>
            ) : null}

            {choice === 'custom' ? (
              <>
                <label className="flex flex-col gap-1 text-sm">
                  <span>服务名称</span>
                  <input
                    className="lm-box"
                    value={name}
                    maxLength={40}
                    autoComplete="off"
                    placeholder="例如：本地服务"
                    onChange={(event) => setName(event.target.value)}
                  />
                </label>
                <div className="flex flex-col gap-1">
                  <label className="flex flex-col gap-1 text-sm">
                    <span>服务地址</span>
                    <input
                      className="lm-box"
                      value={baseUrl}
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="https://example.com/v1"
                      onChange={(event) => setBaseUrl(event.target.value)}
                    />
                  </label>
                  <small className="text-xs opacity-70">兼容 OpenAI 接口的服务地址</small>
                </div>
              </>
            ) : isEdit ? (
              <div className="flex items-center justify-between gap-3 text-sm">
                <span>服务平台</span>
                <span>{preset?.name ?? name}</span>
              </div>
            ) : null}

            <label className="flex flex-col gap-1 text-sm">
              <span>密钥</span>
              <input
                className="lm-box"
                type="password"
                value={key}
                autoComplete="off"
                spellCheck={false}
                placeholder={isEdit ? '留空则保留当前密钥' : '粘贴密钥，保存后不再显示'}
                onChange={(event) => setKey(event.target.value)}
              />
            </label>

            <div className="flex items-center justify-between gap-2">
              <span className="text-sm">
                可用模型
                {selected.length > 0
                  ? `（已选 ${selected.length} / ${LUMA_MAX_SERVICE_MODELS}）`
                  : ''}
              </span>
              <button
                type="button"
                className="lm-pill shrink-0 whitespace-nowrap"
                disabled={!canProbe}
                onClick={() => void probe()}
              >
                {probing ? '正在获取…' : '获取模型'}
              </button>
            </div>

            {available.length > 8 ? (
              <input
                className="lm-box"
                value={filter}
                autoComplete="off"
                aria-label="筛选模型"
                placeholder="筛选模型名称"
                onChange={(event) => setFilter(event.target.value)}
              />
            ) : null}

            {available.length > 0 ? (
              <div
                className="flex flex-col gap-1.5 overflow-y-auto py-1"
                style={{ maxHeight: 200 }}
                role="group"
                aria-label="选择要使用的模型"
              >
                {filteredModels.map((model) => {
                  const checked = selectedIds.has(model.id)
                  const atLimit = !checked && selected.length >= LUMA_MAX_SERVICE_MODELS
                  return (
                    <label
                      key={model.id}
                      className="flex items-center gap-2 text-sm cursor-pointer select-none"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={atLimit}
                        onChange={() => toggleModel(model)}
                      />
                      <span className="truncate" title={model.id}>
                        {model.name}
                      </span>
                    </label>
                  )
                })}
                {filteredModels.length === 0 ? (
                  <p className="text-xs opacity-70">没有匹配的模型</p>
                ) : null}
              </div>
            ) : probed ? null : (
              <p className="text-xs opacity-70">点击“获取模型”后，勾选要提供给 Bot 使用的模型。</p>
            )}

            {wrong ? (
              <p className="lm-wrong" role="alert">
                {wrong}
              </p>
            ) : null}

            <div className="lm-modal-foot">
              <button
                type="button"
                className="lm-big"
                data-plain=""
                disabled={busy}
                onClick={onClose}
              >
                取消
              </button>
              <button type="submit" className="lm-big" data-yes="" disabled={!canSave}>
                {saving ? '正在保存…' : '保存'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </>
  )

  return createPortal(modal, document.body)
}
