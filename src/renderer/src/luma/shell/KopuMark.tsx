import { useId } from 'react'

/** 横版标志：小圆靠进大圆怀里，加上小写的「kopu」。形状和颜色照《Kopu 品牌规范》，不要改。 */
export function KopuMark(): React.JSX.Element {
  const arms = useId()
  return (
    <svg className="lm-mark" viewBox="0 0 640 196" fill="none" role="img" aria-label="Kopu">
      <g transform="translate(-37 -53) scale(1.02)" fill="#EBC344">
        <path d="M118.76 58.76A79.25 79.25 0 1 0 199.24 139.24A57.75 57.75 0 0 1 118.76 58.76Z" />
        <circle cx="164.96" cy="88.04" r="23.5" />
      </g>
      <g transform="translate(200 -10) scale(.94)" stroke="currentColor" strokeWidth="25">
        <clipPath id={arms}>
          <rect y="60" width="130" height="110" />
        </clipPath>
        <path d="M18 14V170M243 60V220M364 60V121.5A37 37 0 0 0 438 121.5M438 60V170" />
        <path clipPath={`url(#${arms})`} d="M100 46L22 126M46 98L98 184" />
        <circle cx="160" cy="115" r="42.5" />
        <circle cx="286" cy="115" r="42.5" />
      </g>
    </svg>
  )
}
