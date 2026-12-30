// Configured third-party model services list + "添加模型服务" action rendered under DeepSeek in Accounts.
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import type { LumaModelService } from '../../../../shared/luma/luma-contract'
import { KEYS_CHANGED, lumaServices } from '../backend/luma-calls'
import { lumaError } from '../bots/bot-actions'
import { ModelServiceModal } from './ModelServiceModal'

type ModalState = { mode: 'add' } | { mode: 'edit'; service: LumaModelService } | null

export function ModelServiceRows({
  onSaved
}: {
  onSaved: () => void
}): React.JSX.Element {
  const [services, setServices] = useState<LumaModelService[]>([])
  const [modal, setModal] = useState<ModalState>(null)
  const [removingId, setRemovingId] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    const load = (): void => {
      if (!lumaServices?.list) {
        return
      }
      void lumaServices.list().then(
        (list) => {
          if (live) {
            setServices(list)
          }
        },
        () => {}
      )
    }
    load()
    window.addEventListener(KEYS_CHANGED, load)
    return () => {
      live = false
      window.removeEventListener(KEYS_CHANGED, load)
    }
  }, [])

  const remove = async (service: LumaModelService): Promise<void> => {
    setRemovingId(service.id)
    try {
      const next = await lumaServices.remove(service.id)
      setServices(next)
      toast.success('已移除模型服务')
    } catch (error) {
      lumaError(error)
    } finally {
      setRemovingId(null)
    }
  }

  return (
    <>
      {services.map((service) => (
        <div key={service.id} className="lm-set-row" style={{ flexWrap: 'wrap' }}>
          <span>
            <b>{service.name}</b>
            <small>{`已选 ${service.models.length} 个模型`}</small>
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              className="lm-pill"
              onClick={() => setModal({ mode: 'edit', service })}
            >
              编辑
            </button>
            <button
              type="button"
              className="lm-pill"
              disabled={removingId === service.id}
              onClick={() => void remove(service)}
            >
              移除
            </button>
          </div>
        </div>
      ))}
      <div className="lm-set-row">
        <span>
          <b>模型服务</b>
          <small>添加其他模型平台或自定义服务</small>
        </span>
        <button type="button" className="lm-pill" onClick={() => setModal({ mode: 'add' })}>
          添加模型服务
        </button>
      </div>
      {modal ? (
        <ModelServiceModal
          service={modal.mode === 'edit' ? modal.service : undefined}
          existingIds={services.map((service) => service.id)}
          onClose={() => setModal(null)}
          onSaved={(next) => {
            setServices(next)
            onSaved()
          }}
        />
      ) : null}
    </>
  )
}
