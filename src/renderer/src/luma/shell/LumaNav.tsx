import { LumaRail } from './LumaRail'
import { createContext, useContext } from 'react'
import { LumaIcon } from '../icons'
import { isLumaRail, readLumaView, setLumaSide, showLumaPage, useLumaView } from '../state/view'
import { LumaMenuButton } from './LumaMenu'
import { isNavOn, NAV_FOOT, NAV_TOP } from './nav-items'

/** By the page's kind: what is new there. */
type NavNews = Partial<Record<'chat' | 'assets', boolean>>

export const NavNewsContext = createContext<NavNews>({})

const isFresh = ({ page: { kind } }: (typeof NAV_TOP)[number], news: NavNews): boolean =>
  (kind === 'chat' || kind === 'assets') && news[kind] === true

function open(item: (typeof NAV_TOP)[number]): void {
  const view = readLumaView()
  // Pressed again on the chats, it folds the Bots away or brings them back.
  if (item.page.kind === 'chat' && view.page.kind === 'chat') {
    setLumaSide(isLumaRail(view))
  } else {
    showLumaPage(item.page)
  }
}

export function LumaNav(): React.JSX.Element | null {
  const news = useContext(NavNewsContext)
  const { page, tiny } = useLumaView()
  if (tiny) {
    return null
  }
  const button = (item: (typeof NAV_TOP)[number]) => ({
    label: item.name,
    icon: item.icon,
    fresh: isFresh(item, news),
    on: isNavOn(item, page),
    onPick: () => open(item)
  })
  return <LumaRail top={NAV_TOP.map(button)} foot={NAV_FOOT.map(button)} />
}

/** The same places as a menu, where the window has no room for the bar. */
export function LumaNavButton(): React.JSX.Element | null {
  const { page, tiny } = useLumaView()
  const news = useContext(NavNewsContext)
  const fresh = NAV_TOP.filter((item) => isFresh(item, news) && !isNavOn(item, page))
  return tiny ? (
    <LumaMenuButton
      label={fresh.length > 0 ? `功能，${fresh.map(({ name }) => name).join('和')}有新消息` : '功能'}
      align="start"
      className="lm-round"
      items={[
        ...[...NAV_TOP, 'line' as const, ...NAV_FOOT].map((item) =>
          item === 'line'
            ? item
            : {
                label: item.name,
                icon: item.icon,
                on: isNavOn(item, page),
                fresh: fresh.includes(item),
                onPick: () => showLumaPage(item.page)
              }
        )
      ]}
    >
      <LumaIcon name="menu" />
      {fresh.length > 0 ? <i /> : null}
    </LumaMenuButton>
  ) : null
}
