// 新 Bot 起步就是「完全权限」，和 Orca 原版一样。只做一次：先把已有的 Bot 固定在它们现在的那一挡，再换默认，所以已有的不变；
// 之后主人在设置里改成什么就是什么。
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { botEffectivePermissionMode } from '../bots/bot-start-options'
import { createLumaStore, type LumaStore } from './luma-store'

type Moved = { moved: boolean }
let store: LumaStore<Moved> | null = null
const movedStore = (): LumaStore<Moved> => (store ??= createLumaStore<Moved>('usual-level', () => ({ moved: false })))

export async function workWithoutAsking(
  runtime: Pick<OrcaRuntimeService, 'bots' | 'requireStore'>,
  kept: LumaStore<Moved> = movedStore()
): Promise<void> {
  if ((await kept.read()).moved) {
    return
  }
  const settings = runtime.requireStore()
  for (const { id } of runtime.bots.list().filter((bot) => !bot.permissionMode)) {
    await runtime.bots.update(id, (bot) =>
      bot.permissionMode
        ? null
        : { permissionMode: botEffectivePermissionMode(settings.getSettings(), bot) === 'full-access' ? 'full-access' : 'ask' }
    )
  }
  settings.updateSettings(
    { agentPermissionDefault: 'full-access', nativeChatPermissionMode: 'full-access' },
    { notifyListeners: true }
  )
  await kept.update((state) => {
    state.moved = true
  })
}
