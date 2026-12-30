// Numbers a Bot recorded, kept as the owner wrote them and added up without a rounding error.

const PLACES = 4
const SCALE = 10n ** BigInt(PLACES)
const PLAIN = /^(-?)0*(\d{1,12})(?:\.(\d{1,4}))?$/

/** The number written one way; null for anything that is not plainly one: 「1,200」, 「28元」, 「约 30」, 「1e3」, 「.5」. */
export function plainNumber(text: string): string | null {
  const [, sign = '', whole, part = ''] = PLAIN.exec(text) ?? []
  if (whole === undefined) {
    return null
  }
  const rest = part.replace(/0+$/, '')
  const value = rest ? `${whole}.${rest}` : whole
  return /^[0.]+$/.test(value) ? '0' : `${sign}${value}`
}

const scaled = (value: string): bigint => {
  const minus = value.startsWith('-')
  const [whole = '0', part = ''] = (minus ? value.slice(1) : value).split('.')
  const units = BigInt(whole) * SCALE + BigInt(part.padEnd(PLACES, '0'))
  return minus ? -units : units
}
const written = (units: bigint): string => {
  const size = units < 0n ? -units : units
  const part = String(size % SCALE).padStart(PLACES, '0').replace(/0+$/, '')
  return `${units < 0n ? '-' : ''}${size / SCALE}${part ? `.${part}` : ''}`
}

export const addUp = (values: readonly string[]): string => written(values.reduce((sum, value) => sum + scaled(value), 0n))
export const minus = (from: string, less: string): string => written(scaled(from) - scaled(less))
export const compare = (a: string, b: string): number => (scaled(a) < scaled(b) ? -1 : scaled(a) > scaled(b) ? 1 : 0)

/** To two places, halves away from zero; null of nothing. */
export function average(values: readonly string[]): string | null {
  if (values.length === 0) {
    return null
  }
  const sum = values.reduce((total, value) => total + scaled(value), 0n)
  const size = sum < 0n ? -sum : sum
  const step = SCALE / 100n
  const by = BigInt(values.length) * step
  const rounded = ((size * 2n + by) / (by * 2n)) * step
  return written(sum < 0n ? -rounded : rounded)
}

/** 「1200.5」 as the owner reads it: 1,200.5 */
export const numberText = (value: string): string => {
  const [whole = '', part] = value.split('.')
  return `${whole.replace(/\B(?=(\d{3})+$)/g, ',')}${part ? `.${part}` : ''}`
}
