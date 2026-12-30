// A presentation slide by slide: where each box of words, picture and table stands, as far as the file says it plainly.
// Charts, drawings made of many shapes and movement are not drawn; the page says it may look a little different.
import { LumaFileTrouble } from './file-trouble'
import { PackedFile, partLinks } from './packed'
import { OfficePictures } from './word'
import { attribute, kid, kids, readXml, type XmlNode } from './xml'
import { themeColors, tinted } from './xlsx'

export type SlideRun = { text: string; bold?: true; italic?: true; underline?: true; color?: string; /** In points. */ size?: number }
export type SlideLine = { runs: SlideRun[]; side?: 'center' | 'right'; depth: number; mark?: string }
export type SlideBox = {
  /** In points, from the slide's upper left. */
  x: number
  y: number
  width: number
  height: number
  turn?: number
  fill?: string
  edge?: string
  round?: true
  picture?: string
  lines?: SlideLine[]
  /** Where words stand in the box. */
  stand?: 'middle' | 'bottom'
  table?: { rows: { height: number; cells: { lines: SlideLine[]; span: number; down: number; fill?: string }[] }[]; widths: number[] }
  /** Something that is there and not drawn. */
  missing?: 'chart' | 'picture' | 'other'
}
export type Slide = { boxes: SlideBox[]; ground?: string; picture?: string; notes?: string }
export type Slides = {
  width: number
  height: number
  slides: Slide[]
  total: number
  pictures: Record<string, { type: string; bytes: Uint8Array }>
}

const PART = 30 * 1024 * 1024
const SLIDES_MOST = 300
const BOXES_MOST = 600
const POINT = 12_700
const points = (value: string | undefined): number => Math.round((Number(value ?? 0) / POINT) * 10) / 10

type Frame = { x: number; y: number; width: number; height: number; turn?: number }
/** How a group's own measure becomes the slide's. */
type Shift = { x: number; y: number; wide: number; high: number }
const PLAIN: Shift = { x: 0, y: 0, wide: 1, high: 1 }

function frameOf(node: XmlNode | undefined, { x, y, wide, high }: Shift): Frame | null {
  const from = kid(node, 'off')
  const size = kid(node, 'ext')
  if (!from || !size) {
    return null
  }
  const turn = Number(attribute(node, 'rot') ?? 0) / 60_000
  return {
    x: x + points(attribute(from, 'x')) * wide,
    y: y + points(attribute(from, 'y')) * high,
    width: points(attribute(size, 'cx')) * wide,
    height: points(attribute(size, 'cy')) * high,
    ...(turn ? { turn } : {})
  }
}

type Sheet = { part: string; tree: XmlNode; links: ReturnType<typeof partLinks>; ground: XmlNode | undefined; root: XmlNode }

export function openSlides(bytes: Uint8Array, most = SLIDES_MOST): Slides {
  const file = new PackedFile(bytes)
  const main = [...partLinks(file, '').values()].find(({ type }) => type === 'officeDocument')?.target ?? 'ppt/presentation.xml'
  const root = readXml(file.text(main, PART))
  if (root.name !== 'presentation') {
    throw new LumaFileTrouble('broken')
  }
  const links = partLinks(file, main)
  const size = kid(root, 'sldSz')
  const ids = kids(kid(root, 'sldIdLst'), 'sldId').flatMap((node) => links.get(node.attributes['r:id'] ?? '')?.target ?? [])
  const pictures = new OfficePictures(file)
  const sheets = new Map<string, Sheet | null>()
  const sheetOf = (part: string | undefined): Sheet | null => {
    if (!part) {
      return null
    }
    if (!sheets.has(part)) {
      const sheet = readXml(file.text(part, PART))
      const tree = kid(sheet, 'cSld', 'spTree')
      sheets.set(part, tree ? { part, tree, root: sheet, links: partLinks(file, part), ground: kid(sheet, 'cSld', 'bg') } : null)
    }
    return sheets.get(part) ?? null
  }
  const linked = (sheet: Sheet | null, type: string): string | undefined => [...(sheet?.links.values() ?? [])].find((link) => link.type === type)?.target
  const themes = new Map<string, string[]>()

  const slideOf = (part: string): Slide => {
    const own = sheetOf(part)
    if (!own) {
      return { boxes: [] }
    }
    const layout = sheetOf(linked(own, 'slideLayout'))
    const master = sheetOf(linked(layout, 'slideMaster'))
    const themePart = linked(master, 'theme') ?? 'ppt/theme/theme1.xml'
    if (!themes.has(themePart)) {
      themes.set(themePart, themeColors(readXml(file.text(themePart, PART))))
    }
    const theme = themes.get(themePart)!
    const map = kid(master?.root, 'clrMap')
    const NAMES = ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink']
    const colorOf = (holder: XmlNode | undefined): string | undefined => {
      const node = holder?.kids.find(({ name }) => /Clr$/.test(name))
      if (!node) {
        return undefined
      }
      const said = attribute(node, 'val') ?? ''
      const place = attribute(map, said) ?? ({ tx1: 'dk1', tx2: 'dk2', bg1: 'lt1', bg2: 'lt2' }[said] ?? said)
      const PRESET: Record<string, string> = { white: '#ffffff', black: '#000000', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00', gray: '#808080' }
      let color = node.name === 'srgbClr' && /^[0-9a-f]{6}$/i.test(said) ? `#${said}` : node.name === 'schemeClr' ? theme[NAMES.indexOf(place)] : node.name === 'sysClr' ? `#${attribute(node, 'lastClr') ?? '000000'}` : PRESET[said]
      if (!color) {
        return undefined
      }
      const share = (name: string): number | null => {
        const value = attribute(kid(node, name), 'val')
        return value ? Number(value) / 100_000 : null
      }
      const darker = share('lumMod')
      const lighter = share('lumOff')
      color = darker !== null && darker < 1 ? (lighter ? tinted(color, lighter) : tinted(color, darker - 1)) : color
      color = share('tint') === null ? color : tinted(color, 1 - share('tint')!)
      color = share('shade') === null ? color : tinted(color, share('shade')! - 1)
      const clear = share('alpha')
      return clear !== null && clear < 1 ? `${color}${Math.round(clear * 255).toString(16).padStart(2, '0')}` : color
    }
    const fillOf = (node: XmlNode | undefined): string | undefined => {
      const middle = kids(kid(node, 'gradFill', 'gsLst'), 'gs')
      return colorOf(kid(node, 'solidFill')) ?? (middle.length > 0 ? colorOf(middle[Math.floor(middle.length / 2)]) : undefined)
    }

    /** A box takes its place and its looks from the same one on the layout, and that from the master's. */
    const under = (node: XmlNode): XmlNode[] => {
      const place = kid(node, 'nvSpPr', 'nvPr', 'ph') ?? kid(node, 'nvPicPr', 'nvPr', 'ph') ?? kid(node, 'nvGraphicFramePr', 'nvPr', 'ph')
      if (!place) {
        return []
      }
      const index = attribute(place, 'idx')
      const type = attribute(place, 'type') ?? 'body'
      const same = (kind: string): string => (kind === 'ctrTitle' ? 'title' : kind === 'subTitle' || kind === 'obj' ? 'body' : kind)
      return [layout, master].flatMap((sheet, at) => {
        const boxes = kids(sheet?.tree, 'sp').flatMap((box) => {
          const other = kid(box, 'nvSpPr', 'nvPr', 'ph')
          return other ? [{ box, index: attribute(other, 'idx'), type: attribute(other, 'type') ?? 'body' }] : []
        })
        const found = (at === 0 && index !== undefined ? boxes.find((box) => box.index === index) : undefined) ?? boxes.find((box) => box.type === type) ?? boxes.find((box) => same(box.type) === same(type))
        return found ? [found.box] : []
      })
    }
    const kindOf = (node: XmlNode): string | undefined => {
      const place = kid(node, 'nvSpPr', 'nvPr', 'ph')
      return place ? (attribute(place, 'type') ?? 'body') : undefined
    }

    /** `ink`: what the box's own style says about words nobody colored. */
    const linesOf = (words: XmlNode | undefined, over: XmlNode[], kind: string | undefined, ink?: string): SlideLine[] => {
      const base = kid(master?.root, 'txStyles', kind === 'title' || kind === 'ctrTitle' ? 'titleStyle' : kind ? 'bodyStyle' : 'otherStyle')
      const shrink = Number(attribute(kid(words, 'bodyPr', 'normAutofit'), 'fontScale') ?? 100_000) / 100_000
      const counts: number[] = []
      return kids(words, 'p').map((line) => {
        const look = kid(line, 'pPr')
        const depth = Math.min(8, Number(attribute(look, 'lvl') ?? 0))
        const level = `lvl${depth + 1}pPr`
        // Nearest first: the line itself, its box, the layout's, the master's, then the master's own way with words.
        const from = [look, kid(words, 'lstStyle', level), ...over.map((box) => kid(box, 'txBody', 'lstStyle', level)), kid(base, level)]
        const first = <T>(read: (node: XmlNode | undefined) => T | undefined): T | undefined => {
          for (const node of from) {
            const value = read(node)
            if (value !== undefined) {
              return value
            }
          }
          return undefined
        }
        const side = first((node) => attribute(node, 'algn'))
        const runs = line.kids.flatMap((run): SlideRun[] => {
          if (run.name === 'br') {
            return [{ text: '\n' }]
          }
          if (run.name !== 'r' && run.name !== 'fld') {
            return []
          }
          const own = kid(run, 'rPr')
          const word = (name: string): string | undefined => attribute(own, name) ?? first((node) => attribute(kid(node, 'defRPr'), name))
          const color = colorOf(kid(own, 'solidFill')) ?? ink ?? first((node) => colorOf(kid(node, 'defRPr', 'solidFill')))
          const points = Number(word('sz') ?? 1_800) / 100
          return [
            {
              text: kid(run, 't')?.text ?? '',
              size: Math.round(points * shrink * 10) / 10,
              ...(/^(?:1|true)$/.test(word('b') ?? '') ? { bold: true } : {}),
              ...(/^(?:1|true)$/.test(word('i') ?? '') ? { italic: true } : {}),
              ...(/^(?:sng|dbl)$/.test(attribute(own, 'u') ?? '') ? { underline: true } : {}),
              ...(color ? { color } : {})
            }
          ]
        })
        const bullet = first((node) => node?.kids.find(({ name }) => /^bu(?:None|Char|AutoNum|Blip)$/.test(name)))
        let mark: string | undefined
        if (runs.some(({ text }) => text.trim())) {
          if (bullet?.name === 'buAutoNum') {
            counts[depth] = (counts[depth] ?? Number(attribute(bullet, 'startAt') ?? 1) - 1) + 1
            counts.length = depth + 1
            mark = `${counts[depth]}.`
          } else if (bullet?.name === 'buChar' || bullet?.name === 'buBlip') {
            // The sign itself is often from a font of signs, where it means something else.
            const sign = attribute(bullet, 'char') ?? '•'
            mark = /^[•\-–—*○◦▪■□◆◇➢✓√·]$/.test(sign) ? sign : '•'
          }
        }
        return { runs, depth, ...(side === 'ctr' ? { side: 'center' } : side === 'r' ? { side: 'right' } : {}), ...(mark ? { mark } : {}) }
      })
    }

    const boxes: SlideBox[] = []
    const draw = (sheet: Sheet, tree: XmlNode, shift: Shift, mine: boolean, turns = 0): void => {
      for (const node of tree.kids) {
        if (boxes.length >= BOXES_MOST) {
          return
        }
        if (/^(?:1|true)$/.test(attribute(node.kids[0]?.kids[0], 'hidden') ?? '')) {
          continue
        }
        if (node.name === 'AlternateContent') {
          const choice = kid(node, 'Fallback') ?? kid(node, 'Choice')
          if (choice && turns < 12) {
            draw(sheet, choice, shift, mine, turns + 1)
          }
        } else if (node.name === 'grpSp' && turns < 12) {
          const place = kid(node, 'grpSpPr', 'xfrm')
          const frame = frameOf(place, shift)
          const inner = { x: points(attribute(kid(place, 'chOff'), 'x')), y: points(attribute(kid(place, 'chOff'), 'y')) }
          const wide = points(attribute(kid(place, 'chExt'), 'cx'))
          const high = points(attribute(kid(place, 'chExt'), 'cy'))
          if (!frame) {
            draw(sheet, node, shift, mine, turns + 1)
            continue
          }
          const scale = { wide: wide ? frame.width / wide : shift.wide, high: high ? frame.height / high : shift.high }
          draw(sheet, node, { ...scale, x: frame.x - inner.x * scale.wide, y: frame.y - inner.y * scale.high }, mine, turns + 1)
        } else if (node.name === 'sp' || node.name === 'cxnSp') {
          const kind = kindOf(node)
          // Boxes on a layout to be filled in hold words only for whoever fills them.
          if (!mine && kind) {
            continue
          }
          const over = under(node)
          const looks = [node, ...over].map((box) => kid(box, 'spPr'))
          const frame = looks.map((look) => frameOf(kid(look, 'xfrm'), shift)).find((found) => found !== null)
          if (!frame) {
            continue
          }
          const own = kid(node, 'spPr')
          const shape = attribute(kid(own, 'prstGeom'), 'prst')
          const styled = kid(node, 'style')
          const bare = kid(own, 'noFill') !== undefined
          const fill = bare || node.name === 'cxnSp' ? undefined : (looks.map(fillOf).find(Boolean) ?? (Number(attribute(kid(styled, 'fillRef'), 'idx') ?? 0) > 0 ? colorOf(kid(styled, 'fillRef')) : undefined))
          const line = kid(own, 'ln')
          const edge = kid(line, 'noFill') ? undefined : (fillOf(line) ?? (Number(attribute(kid(styled, 'lnRef'), 'idx') ?? 0) > 0 ? colorOf(kid(styled, 'lnRef')) : undefined))
          const words = kid(node, 'txBody')
          const lines = linesOf(words, over, kind, colorOf(kid(styled, 'fontRef')))
          const stand = [words, ...over.map((box) => kid(box, 'txBody'))].map((box) => attribute(kid(box, 'bodyPr'), 'anchor')).find(Boolean)
          const said = lines.some(({ runs }) => runs.some(({ text }) => text.trim()))
          const block = kid(own, 'blipFill') ? pictures.take(sheet.links.get(attribute(kid(own, 'blipFill', 'blip'), 'embed') ?? '')?.target) : null
          if (!said && !fill && !edge && !block) {
            continue
          }
          boxes.push({
            ...frame,
            ...(fill ? { fill } : {}),
            ...(edge ? { edge } : {}),
            ...(/^(?:roundRect|ellipse|flowChartTerminator|round2SameRect)$/.test(shape ?? '') ? { round: true } : {}),
            ...(block ? { picture: block } : {}),
            ...(said ? { lines } : {}),
            ...(stand === 'ctr' ? { stand: 'middle' } : stand === 'b' ? { stand: 'bottom' } : {})
          })
        } else if (node.name === 'pic') {
          const frame = [node, ...under(node)].map((box) => frameOf(kid(box, 'spPr', 'xfrm'), shift)).find((found) => found !== null)
          const picture = pictures.take(sheet.links.get(attribute(kid(node, 'blipFill', 'blip'), 'embed') ?? '')?.target)
          if (frame) {
            boxes.push({ ...frame, ...(picture ? { picture } : { missing: 'picture' }) })
          }
        } else if (node.name === 'graphicFrame') {
          const frame = frameOf(kid(node, 'xfrm'), shift)
          const table = kid(node, 'graphic', 'graphicData', 'tbl')
          if (!frame) {
            continue
          }
          if (!table) {
            boxes.push({ ...frame, missing: /chart/.test(attribute(kid(node, 'graphic', 'graphicData'), 'uri') ?? '') ? 'chart' : 'other' })
            continue
          }
          boxes.push({
            ...frame,
            table: {
              widths: kids(kid(table, 'tblGrid'), 'gridCol').map((column) => points(attribute(column, 'w')) * shift.wide),
              rows: kids(table, 'tr').map((row, at) => ({
                height: points(attribute(row, 'h')) * shift.high,
                cells: kids(row, 'tc').flatMap((cell) => {
                  if (attribute(cell, 'hMerge') || attribute(cell, 'vMerge')) {
                    return []
                  }
                  const head = at === 0 && /^(?:1|true)$/.test(attribute(kid(table, 'tblPr'), 'firstRow') ?? '')
                  const fill = fillOf(kid(cell, 'tcPr')) ?? (head && !kid(cell, 'tcPr', 'noFill') ? theme[4] : undefined)
                  const lines = linesOf(kid(cell, 'txBody'), [], undefined)
                  return [
                    {
                      span: Number(attribute(cell, 'gridSpan') ?? 1),
                      down: Number(attribute(cell, 'rowSpan') ?? 1),
                      lines: head ? lines.map((line) => ({ ...line, runs: line.runs.map((run) => ({ ...run, bold: true as const, color: kid(cell, 'tcPr', 'solidFill') ? run.color : '#ffffff' })) })) : lines,
                      ...(fill ? { fill } : {})
                    }
                  ]
                })
              }))
            }
          })
        }
      }
    }
    const hides = (sheet: Sheet | null): boolean => attribute(sheet?.root, 'showMasterSp') === '0'
    if (master && !hides(own) && !hides(layout)) {
      draw(master, master.tree, PLAIN, false)
    }
    if (layout && !hides(own)) {
      draw(layout, layout.tree, PLAIN, false)
    }
    draw(own, own.tree, PLAIN, true)
    let ground: string | undefined
    let picture: string | null = null
    for (const sheet of [own, layout, master]) {
      const look = kid(sheet?.ground, 'bgPr')
      ground = fillOf(look) ?? colorOf(kid(sheet?.ground, 'bgRef'))
      picture = look ? pictures.take(sheet?.links.get(attribute(kid(look, 'blipFill', 'blip'), 'embed') ?? '')?.target) : null
      if (ground || picture || sheet?.ground) {
        break
      }
    }
    return { boxes, ...(ground ? { ground } : {}), ...(picture ? { picture } : {}) }
  }

  return {
    width: points(attribute(size, 'cx')) || 960,
    height: points(attribute(size, 'cy')) || 540,
    slides: ids.slice(0, most).map(slideOf),
    total: ids.length,
    pictures: pictures.taken
  }
}
