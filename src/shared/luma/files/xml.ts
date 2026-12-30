// Enough XML for office files: elements, attributes and text. Declarations are skipped, never followed, so nothing in a
// file can name another file or unfold itself.
export type XmlNode = {
  /** Without its prefix: `w:p` is `p`. */
  name: string
  /** As written, prefixes kept: `r:id` stands beside `id`. */
  attributes: Record<string, string>
  kids: XmlNode[]
  text: string
}

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
export const plainXml = (xml: string): string =>
  xml.includes('&')
    ? xml.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w+));/gi, (whole, hex: string, digits: string, name: string) => {
        const code = hex ? parseInt(hex, 16) : digits ? Number(digits) : null
        return code === null ? (NAMED[name] ?? whole) : code <= 0x10ffff ? String.fromCodePoint(code) : ''
      })
    : xml

const ATTRIBUTE = /([^\s=/<>"']+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
export function attributesOf(tag: string): Record<string, string> {
  const found: Record<string, string> = Object.create(null)
  for (const [, name, double, single] of tag.matchAll(ATTRIBUTE)) {
    found[name!] = plainXml(double ?? single ?? '')
  }
  return found
}

const DEEPEST = 256

/** The outermost element with all it holds; a file cut short gives what was there. */
export function readXml(xml: string): XmlNode {
  const root: XmlNode = { name: '', attributes: {}, kids: [], text: '' }
  const open: XmlNode[] = [root]
  let at = 0
  while (at < xml.length) {
    const start = xml.indexOf('<', at)
    if (start < 0) {
      break
    }
    if (start > at) {
      open.at(-1)!.text += plainXml(xml.slice(at, start))
    }
    const skip = xml.startsWith('<!--', start) ? '-->' : xml.startsWith('<![CDATA[', start) ? ']]>' : xml.startsWith('<?', start) ? '?>' : null
    if (skip) {
      const end = xml.indexOf(skip, start)
      if (skip === ']]>') {
        open.at(-1)!.text += xml.slice(start + 9, end < 0 ? undefined : end)
      }
      at = end < 0 ? xml.length : end + skip.length
      continue
    }
    const end = endOfTag(xml, start)
    if (end < 0) {
      break
    }
    at = end + 1
    const tag = xml.slice(start + 1, end)
    if (tag.startsWith('!')) {
      continue
    }
    if (tag.startsWith('/')) {
      if (open.length > 1) {
        open.pop()
      }
      continue
    }
    const closed = tag.endsWith('/')
    const name = /^[^\s/]+/.exec(tag)?.[0] ?? ''
    const node: XmlNode = { name: name.slice(name.indexOf(':') + 1), attributes: attributesOf(tag.slice(name.length)), kids: [], text: '' }
    open.at(-1)!.kids.push(node)
    if (!closed) {
      if (open.length > DEEPEST) {
        throw new Error('XML too deep')
      }
      open.push(node)
    }
  }
  return root.kids[0] ?? root
}

/** Where a tag ends; a `>` inside an attribute's quotes is not its end. */
function endOfTag(xml: string, start: number): number {
  let end = xml.indexOf('>', start)
  const quoted = xml.indexOf('"', start)
  if (quoted < 0 || end < quoted) {
    return end
  }
  let quote = ''
  for (end = start; end < xml.length; end += 1) {
    const sign = xml[end]!
    if (quote ? sign === quote : sign === '"' || sign === "'") {
      quote = quote ? '' : sign
    } else if (!quote && sign === '>') {
      return end
    }
  }
  return -1
}

export const kid = (node: XmlNode | undefined, ...path: string[]): XmlNode | undefined =>
  path.reduce<XmlNode | undefined>((from, name) => from?.kids.find((child) => child.name === name), node)
export const kids = (node: XmlNode | undefined, name: string): XmlNode[] => node?.kids.filter((child) => child.name === name) ?? []

/** An attribute by its own name, whatever its prefix. */
export function attribute(node: XmlNode | undefined, name: string): string | undefined {
  if (!node) {
    return undefined
  }
  const exact = node.attributes[name]
  return exact ?? Object.entries(node.attributes).find(([key]) => key.endsWith(`:${name}`))?.[1]
}

/** Every element of a name inside, in order, however deep; those inside one found are not looked for again. */
export function within(node: XmlNode | undefined, name: string, found: XmlNode[] = []): XmlNode[] {
  for (const child of node?.kids ?? []) {
    if (child.name === name) {
      found.push(child)
    } else {
      within(child, name, found)
    }
  }
  return found
}
