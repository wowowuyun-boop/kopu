import feishuLogo from '@/assets/connector-brands/feishu.png'
import txdocsLogo from '@/assets/connector-brands/tencent-docs.png'
import didaLogo from '@/assets/connector-brands/dida.png'
import canvaLogo from '@/assets/connector-brands/canva.png'
import notionLogo from '@/assets/connector-brands/notion.svg'
import gmail from '@/assets/google-products/gmail.svg'
import googlecalendar from '@/assets/google-products/calendar.svg'
import googledrive from '@/assets/google-products/drive.svg'
import slack from '@/assets/connector-brands/slack.svg'
import { GitHubIcon } from '@/components/icons/GitHubIcon'
import outlook from '@/assets/connector-brands/outlook.svg'
import { isAppSlug, type AppSlug } from '../../../../shared/luma/composio'
import { LumaIcon } from '../icons'
import type { LumaToolBrand } from './connector-tools'

export function ConnectorIcon({ brand }: { brand: LumaToolBrand | AppSlug }): React.JSX.Element {
  if (brand === 'github')
    return (
      <i className="lm-maker" aria-hidden>
        <GitHubIcon width={18} height={18} />
      </i>
    )
  if (isAppSlug(brand)) {
    const logo = { gmail, googlecalendar, googledrive, slack, outlook }[brand]
    return (
      <i className="lm-maker" aria-hidden>
        <img src={logo} alt="" draggable={false} />
      </i>
    )
  }
  if (brand !== 'composio' && brand !== 'custom') {
    const logo = { notion: notionLogo, feishu: feishuLogo, txdocs: txdocsLogo, dida: didaLogo, canva: canvaLogo }[brand]
    return (
      <i className="lm-maker" aria-hidden>
        <img src={logo} alt="" draggable={false} />
      </i>
    )
  }
  if (brand === 'composio') {
    return (
      <i className="lm-maker" aria-hidden>
        <svg
          viewBox="0 0 24 24"
          width="18"
          height="18"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect x="3.5" y="3.5" width="7" height="7" rx="1.8" />
          <rect x="13.5" y="3.5" width="7" height="7" rx="1.8" />
          <rect x="3.5" y="13.5" width="7" height="7" rx="1.8" />
          <rect x="13.5" y="13.5" width="7" height="7" rx="1.8" />
        </svg>
      </i>
    )
  }
  return (
    <i className="lm-maker" aria-hidden>
      <LumaIcon name="plug" />
    </i>
  )
}
