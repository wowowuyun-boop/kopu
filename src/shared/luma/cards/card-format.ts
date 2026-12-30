// A card a Bot writes in its reply: a flat table of parts and the data they point at, after A2UI v1.0. Read here into
// something that can only be drawn one way. Anything unknown, broken or claiming to be the software makes it no card.

export const CARD_CATALOG = 'https://lumako.app/catalogs/cards/v2.json'

export type CardItem = { id: string; title: string; note: string; trailing: string; lines: string[] }
export type CardMetric = { label: string; value: string; unit: string; note: string }
export type CardButton =
  /** Goes to the Bot as the owner's words: just what the button says. */
  | { does: 'say'; label: string; main: boolean }
  | { does: 'file' | 'web'; label: string; main: boolean; target: string }

export type CardPart =
  | { is: 'row'; label: string; value: string; note: string; detail: string }
  | { is: 'tiles'; items: CardItem[] }
  | { is: 'points'; items: CardItem[] }
  | { is: 'checks'; items: CardItem[]; on: string[] }
  | { is: 'choices'; items: CardItem[]; on: string[]; many: boolean }
  | { is: 'metric'; items: CardMetric[] }

export type LumaCard = {
  title: string
  subtitle: string
  status: string
  parts: CardPart[]
  buttons: CardButton[]
}

const MOST_CHARS = 16_000
const MOST_PARTS = 12
const MOST_ITEMS = 24
const LONG = 600

class NoCard extends Error {}
const no = (why: string): never => {
  throw new NoCard(why)
}

type Fields = Record<string, unknown>
const isFields = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const has = (from: object, key: string): boolean => Object.hasOwn(from, key)

function only(from: Fields, ...keys: string[]): void {
  const extra = Object.keys(from).find((key) => !keys.includes(key))
  if (extra !== undefined) {
    no(`unknown field ${extra}`)
  }
}

/** The software's own words for a permission or a failure. A Bot's card may not wear them. */
const OWN_WORDS = /等你决定|要你决定|需要你同意|是否允许|没做成|没发出去|权限(?:请求|询问|申请)/
const OWN_BUTTONS = /就这一次|这件事都行|以后不用再问|以后都(?:允许|可以)|(?:允许|授权|批准)/

function reader(data: Fields) {
  const at = (path: string): unknown => {
    let value: unknown = data
    for (const step of path.slice(1).split('/')) {
      const key = step.replaceAll('~1', '/').replaceAll('~0', '~')
      if ((!isFields(value) && !Array.isArray(value)) || !has(value, key)) {
        return no(`nothing at ${path}`)
      }
      value = Reflect.get(value, key)
    }
    return value
  }
  const plain = (value: unknown): unknown => {
    if (isFields(value) && has(value, '@path')) {
      only(value, '@path')
      const path = value['@path']
      return typeof path === 'string' && path.startsWith('/') ? at(path) : no('bad path')
    }
    return value
  }
  const text = (value: unknown, most = LONG): string => {
    const said = plain(value)
    if (said === undefined || said === null) {
      return ''
    }
    if (typeof said !== 'string' && typeof said !== 'number') {
      return no('not words')
    }
    const words = String(said).trim()
    return words.length > most ? no('too long') : words
  }
  const need = (value: unknown, most?: number): string => text(value, most) || no('no words')
  const list = (value: unknown, most: number): unknown[] => {
    const found = plain(value)
    return Array.isArray(found) && found.length > 0 && found.length <= most ? found : no('not a list')
  }
  return { at, text, need, list }
}
type Reader = ReturnType<typeof reader>

function readItems(read: Reader, value: unknown): { items: CardItem[]; on: string[] } {
  const on: string[] = []
  const items = read.list(value, MOST_ITEMS).map((entry, at): CardItem => {
    if (!isFields(entry)) {
      return no('not an item')
    }
    only(entry, 'id', 'title', 'lines', 'note', 'trailing', 'checked')
    const id = read.text(entry.id, 80) || String(at + 1)
    if (entry.checked === true) {
      on.push(id)
    }
    return {
      id,
      title: read.need(entry.title, 200),
      note: read.text(entry.note),
      trailing: read.text(entry.trailing, 40),
      lines: entry.lines === undefined ? [] : read.list(entry.lines, 12).map((line) => read.need(line, 200))
    }
  })
  return new Set(items.map(({ id }) => id)).size === items.length ? { items, on } : no('same id twice')
}

function readList(read: Reader, part: Fields): CardPart {
  only(part, 'id', 'component', 'mode', 'selectionMode', 'selectedPath', 'items')
  const { mode = 'points', selectionMode = 'none', selectedPath } = part
  if (!['tiles', 'points', 'choices'].includes(String(mode)) || !['none', 'single', 'multiple'].includes(String(selectionMode))) {
    no('unknown list')
  }
  const { items, on } = readItems(read, part.items)
  if (selectedPath !== undefined) {
    if (typeof selectedPath !== 'string' || !selectedPath.startsWith('/')) {
      no('bad path')
    }
    // Models write a single choice as a list of one, too.
    const picked = read.at(String(selectedPath))
    on.push(...(Array.isArray(picked) ? picked : [picked]).filter((id): id is string => typeof id === 'string'))
  }
  const known = [...new Set(on)].filter((id) => items.some((item) => item.id === id))
  if (mode === 'choices' || selectionMode === 'single') {
    const many = selectionMode === 'multiple'
    return { is: 'choices', items, many, on: many ? known : [known[0] ?? items[0]!.id] }
  }
  if (selectionMode === 'multiple') {
    return { is: 'checks', items, on: known }
  }
  return { is: mode === 'tiles' ? 'tiles' : 'points', items }
}

function webAddress(value: string): string | null {
  try {
    const url = new URL(value)
    return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password ? url.href : null
  } catch {
    return null
  }
}

/** Null: nothing real is behind it, so it is not shown. */
function readButton(read: Reader, value: unknown): CardButton | null {
  if (!isFields(value)) {
    return no('not a button')
  }
  only(value, 'id', 'label', 'emphasis', 'disabled', 'action')
  if (value.emphasis !== undefined && !['primary', 'secondary', 'ghost'].includes(String(value.emphasis))) {
    no('unknown emphasis')
  }
  const label = read.need(value.label, 40)
  const main = value.emphasis === 'primary'
  const { action } = value
  if (!isFields(action) || (value.disabled !== undefined && value.disabled !== false) || OWN_BUTTONS.test(label)) {
    return null
  }
  if (isFields(action.event)) {
    const { name, userMessage } = action.event
    return name === 'say' || (typeof userMessage === 'string' && userMessage.trim()) ? { does: 'say', label, main } : null
  }
  if (isFields(action.functionCall) && isFields(action.functionCall.args)) {
    const { '@call': what, args } = action.functionCall
    const given = isFields(args) ? args : {}
    if (what === 'openUrl' && typeof given.url === 'string') {
      const target = webAddress(given.url)
      return target ? { does: 'web', label, main, target } : null
    }
    if (what === 'openFile' && typeof given.path === 'string' && given.path.trim() && !/^[a-z][a-z\d+.-]+:/i.test(given.path)) {
      return { does: 'file', label, main, target: given.path.trim() }
    }
  }
  return null
}

function readSurface(surface: Fields): LumaCard {
  only(surface, 'surfaceId', 'catalogId', 'fallbackText', 'components', 'dataModel')
  if (surface.catalogId !== undefined && surface.catalogId !== CARD_CATALOG) {
    no('another catalog')
  }
  if (surface.dataModel !== undefined && !isFields(surface.dataModel)) {
    no('bad data')
  }
  const read = reader(isFields(surface.dataModel) ? surface.dataModel : {})
  const table = new Map<string, Fields>()
  for (const part of read.list(surface.components, MOST_PARTS + 1)) {
    if (!isFields(part) || typeof part.id !== 'string' || table.has(part.id)) {
      return no('bad part')
    }
    table.set(part.id, part)
  }
  const root = table.get('root')
  if (root?.component !== 'Card' || !Array.isArray(root.children)) {
    return no('no root')
  }
  only(root, 'id', 'component', 'variant', 'children')
  // Yellow and red are the software's: a Bot's card in them would pass for a real question or a real failure.
  if (root.variant !== undefined && root.variant !== 'surface') {
    no('not its colour')
  }
  if (new Set(root.children).size !== root.children.length || root.children.length !== table.size - 1) {
    no('parts left over')
  }
  const card: LumaCard = { title: '', subtitle: '', status: '', parts: [], buttons: [] }
  let mains = 0
  for (const id of root.children) {
    const part = table.get(String(id)) ?? no('missing part')
    switch (part.component) {
      case 'Title':
        only(part, 'id', 'component', 'text', 'subtitle', 'status')
        if (card.title) {
          no('two titles')
        }
        card.title = read.need(part.text, 120)
        card.subtitle = read.text(part.subtitle)
        card.status = read.text(part.status, 40)
        break
      case 'Row':
        only(part, 'id', 'component', 'label', 'value', 'note', 'detail')
        card.parts.push({
          is: 'row',
          label: read.need(part.label),
          value: read.text(part.value, 120),
          note: read.text(part.note),
          detail: read.text(part.detail, 4_000)
        })
        break
      case 'List':
        card.parts.push(readList(read, part))
        break
      case 'Metric':
        only(part, 'id', 'component', 'columns', 'items')
        card.parts.push({
          is: 'metric',
          items: read.list(part.items, 3).map((item) => {
            if (!isFields(item)) {
              return no('not a number')
            }
            only(item, 'label', 'value', 'unit', 'note')
            return { label: read.need(item.label, 60), value: read.need(item.value, 24), unit: read.text(item.unit, 12), note: read.text(item.note) }
          })
        })
        break
      case 'Buttons': {
        only(part, 'id', 'component', 'items')
        const items = read.list(part.items, 4)
        mains += items.filter((item) => isFields(item) && item.emphasis === 'primary').length
        card.buttons.push(...items.flatMap((item) => readButton(read, item) ?? []))
        break
      }
      default:
        no('unknown part')
    }
  }
  const choices = card.parts.filter(({ is }) => is === 'choices').length
  if (!card.title || mains > 1 || choices > 1 || (card.parts.length === 0 && card.buttons.length === 0)) {
    no('not a whole card')
  }
  if ([card.title, card.status, card.subtitle].some((words) => OWN_WORDS.test(words))) {
    no('the software says that itself')
  }
  if (choices > 0) {
    // What a choice goes out with is the software's own button; the Bot's would be a second one for the same thing.
    card.buttons = card.buttons.filter(({ does }) => does !== 'say')
  }
  return card
}

/** The card in `json`, or null when it is not one to be shown. */
export function readCard(json: string): LumaCard | null {
  if (json.length > MOST_CHARS) {
    return null
  }
  try {
    const given: unknown = JSON.parse(json)
    if (!isFields(given)) {
      return null
    }
    only(given, 'version', 'createSurface')
    if (given.version !== undefined && given.version !== '1.0') {
      return null
    }
    return isFields(given.createSurface) ? readSurface(given.createSurface) : null
  } catch (error) {
    if (error instanceof NoCard || error instanceof SyntaxError) {
      return null
    }
    throw error
  }
}
