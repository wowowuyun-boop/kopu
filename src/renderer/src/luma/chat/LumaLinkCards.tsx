import { LumaIcon } from '../icons'
import { copyWords, openLumaWeb, openOutside } from '../open/open-actions'
import { useLumaPlace } from '../open/place-context'
import { LumaMenuButton } from '../shell/LumaMenu'
import { hostOf, type LumaLink } from './result-parts'

/** Drawn from the bot's own words alone; nothing is fetched for a preview. */
export function LumaLinkCards({ links }: { links: readonly LumaLink[] }): React.JSX.Element {
  const place = useLumaPlace()
  return (
    <div className="lm-links">
      {links.map(({ url, title, note }) => {
        const host = hostOf(url)
        return (
          <div key={url} className="lm-file" data-link="">
            <button type="button" className="lm-file-main" title={url} onClick={() => openLumaWeb(place, url)}>
              <span className="lm-site" aria-hidden>
                <LumaIcon name="globe" />
              </span>
              <span>
                <b>
                  <span>{title || host}</span>
                </b>
                <small>{note || (title ? host : url.replace(/^https?:\/\/(?:www\.)?/, ''))}</small>
              </span>
              <em>打开</em>
            </button>
            <LumaMenuButton
              label={`${title || host}：更多`}
              items={[
                { label: '用默认浏览器打开', icon: 'globe', onPick: () => openOutside(url) },
                { label: '复制链接', icon: 'copy', onPick: () => copyWords(url) }
              ]}
            />
          </div>
        )
      })}
    </div>
  )
}
