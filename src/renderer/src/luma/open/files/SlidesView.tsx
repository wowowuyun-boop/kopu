import { useLayoutEffect, useRef, useState } from 'react'
import type { Slide, SlideBox, SlideLine, Slides } from '../../../../../shared/luma/files/slides'
import { usePictures } from './use-office-file'

type Urls = Record<string, string>
const MISSING = { chart: '无法预览图表', picture: '无法预览图片', other: '无法预览此对象' }

function Lines({ lines }: { lines: readonly SlideLine[] }): React.JSX.Element {
  return (
    <>
      {lines.map(({ runs, side, depth, mark }, at) => {
        const size = runs.find(({ text }) => text.trim())?.size ?? 18
        return (
          <p key={at} style={{ textAlign: side, fontSize: size, paddingLeft: mark ? depth * 24 + size * 1.1 : depth * 24, textIndent: mark ? -size * 1.1 : undefined }}>
            {mark ? <i style={{ width: size * 1.1, color: runs[0]?.color }}>{mark}</i> : null}
            {runs.map(({ text, bold, italic, underline, color, size: own }, one) => (
              <span
                key={one}
                style={{ color, fontSize: own, ...(bold ? { fontWeight: 600 } : {}), ...(italic ? { fontStyle: 'italic' } : {}), ...(underline ? { textDecoration: 'underline' } : {}) }}
              >
                {text}
              </span>
            ))}
          </p>
        )
      })}
    </>
  )
}

function Box({ box, urls }: { box: SlideBox; urls: Urls }): React.JSX.Element {
  const { x, y, width, height, turn, fill, edge, round, picture, lines, stand, table, missing } = box
  return (
    <div
      className="lm-slide-box"
      data-words={lines ? '' : undefined}
      data-missing={missing ? '' : undefined}
      style={{
        left: x,
        top: y,
        width,
        // A thin line has no height of its own.
        height: Math.max(height, edge ? 1 : 0),
        background: fill,
        ...(edge ? { border: `1px solid ${edge}` } : {}),
        ...(round ? { borderRadius: Math.min(width, height) / 6 } : {}),
        ...(turn ? { rotate: `${turn}deg` } : {}),
        ...(stand ? { justifyContent: stand === 'middle' ? 'center' : 'flex-end' } : {})
      }}
    >
      {picture && urls[picture] ? <img src={urls[picture]} alt="" draggable={false} /> : null}
      {lines ? <Lines lines={lines} /> : null}
      {missing ? MISSING[missing] : null}
      {table ? (
        <table>
          <colgroup>
            {table.widths.map((wide, at) => (
              <col key={at} style={{ width: wide }} />
            ))}
          </colgroup>
          <tbody>
            {table.rows.map((row, at) => (
              <tr key={at} style={{ height: row.height }}>
                {row.cells.map((cell, column) => (
                  <td key={column} colSpan={cell.span} rowSpan={cell.down} style={{ background: cell.fill }}>
                    <Lines lines={cell.lines} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </div>
  )
}

function Page({ slide, at, of, width, height, scale, urls }: { slide: Slide; at: number; of: number; width: number; height: number; scale: number; urls: Urls }): React.JSX.Element {
  return (
    <figure style={{ containIntrinsicSize: `auto ${height * scale + 30}px` }}>
      <div className="lm-slide" style={{ width: width * scale, height: height * scale, background: slide.ground ?? '#fff' }}>
        {slide.picture && urls[slide.picture] ? <img className="lm-slide-ground" src={urls[slide.picture]} alt="" /> : null}
        <div style={{ width, height, scale: String(scale) }}>
          {slide.boxes.map((box, one) => (
            <Box key={one} box={box} urls={urls} />
          ))}
        </div>
      </div>
      <figcaption>
        第 {at + 1} 页，共 {of} 页
      </figcaption>
    </figure>
  )
}

export function SlidesView({ slides: { width, height, slides, total, pictures } }: { slides: Slides }): React.JSX.Element {
  const urls = usePictures(pictures)
  const box = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState(0)
  useLayoutEffect(() => {
    const element = box.current
    if (!element) {
      return
    }
    const look = (): void => setRoom(Math.min(960, element.clientWidth - 40))
    look()
    const watch = new ResizeObserver(look)
    watch.observe(element)
    return () => watch.disconnect()
  }, [])
  return slides.length === 0 ? (
    <p className="lm-view-note">文件没有幻灯片。</p>
  ) : (
    <div ref={box} className="lm-slides">
      <p className="lm-view-foot">预览排版可能与原文不同，不显示动画和图表。</p>
      {room > 0
        ? slides.map((slide, at) => <Page key={at} slide={slide} at={at} of={total} width={width} height={height} scale={room / width} urls={urls} />)
        : null}
      {total > slides.length ? <p className="lm-view-foot">只显示前 {slides.length} 页，共 {total} 页。</p> : null}
    </div>
  )
}
