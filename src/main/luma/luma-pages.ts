// Pages the left column can hold beside Bots. None ship yet; a future page adds itself here once.
import type { LumaPage } from '../../shared/luma/luma-contract'

const pages = new Map<string, LumaPage>()

export function registerLumaPage(page: LumaPage): void {
  if (pages.has(page.id)) {
    throw new Error(`Luma page ${page.id} is registered twice`)
  }
  pages.set(page.id, page)
}

export const lumaPages = (): LumaPage[] => [...pages.values()]
