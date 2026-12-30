import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { firstRun, isOpeningDue, noteFirstRunDone, noteOpeningAtStart, noteOpeningPlayed } from './opening-first'

let folder = ''
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'luma-opening-'))
  vi.stubEnv('LUMA_MODE', 'public')
  vi.stubEnv('LUMA_FIRST_RUN', '')
})
afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(folder, { recursive: true, force: true })
})
const noted = (): unknown => JSON.parse(readFileSync(join(folder, 'luma-opening.json'), 'utf8'))

it('is due on a new installation until it has played, and never after', () => {
  expect(noteOpeningAtStart(folder)).toBe(true)
  // The Bots are made in this very start; one that broke off before the opening still gets it.
  mkdirSync(join(folder, 'bots'))
  expect(noteOpeningAtStart(folder)).toBe(true)
  noteOpeningPlayed(folder)
  expect(isOpeningDue()).toBe(false)
  expect(noteOpeningAtStart(folder)).toBe(false)
})

it('is not for someone who had Lumako before', () => {
  mkdirSync(join(folder, 'bots'))
  expect(noteOpeningAtStart(folder)).toBe(false)
  rmSync(join(folder, 'bots'), { recursive: true })
  expect(noteOpeningAtStart(folder)).toBe(false)
})

it('does not play when it could not be noted, or the note can not be read', () => {
  expect(noteOpeningAtStart(join(folder, 'not', 'there'))).toBe(false)
  writeFileSync(join(folder, 'luma-opening.json'), '{')
  expect(noteOpeningAtStart(folder)).toBe(false)
})

it('writes down nothing but whether it played', () => {
  noteOpeningAtStart(folder)
  expect(JSON.parse(readFileSync(join(folder, 'luma-opening.json'), 'utf8'))).toEqual({ state: 'due' })
})

describe('the first pages', () => {
  it('come back after a start that broke off among them, without the opening, and never once they are through', () => {
    noteOpeningAtStart(folder)
    expect(firstRun()).toBe('yes')
    noteOpeningPlayed(folder)
    expect(noteOpeningAtStart(folder)).toBe(false)
    expect([firstRun(), isOpeningDue()]).toEqual(['yes', false])
    noteFirstRunDone(folder)
    expect(firstRun()).toBe('no')
    // A window that comes late to say the opening is over changes nothing.
    noteOpeningPlayed(folder)
    noteOpeningAtStart(folder)
    expect([firstRun(), noted()]).toEqual(['no', { state: 'done' }])
  })
  it('are not for someone who had Lumako before, nor for the owner’s own copy', () => {
    mkdirSync(join(folder, 'bots'))
    noteOpeningAtStart(folder)
    expect(firstRun()).toBe('no')
    rmSync(join(folder, 'bots'), { recursive: true })
    rmSync(join(folder, 'luma-opening.json'))
    vi.stubEnv('LUMA_MODE', '')
    noteOpeningAtStart(folder)
    expect(firstRun()).toBe('no')
  })
  it('asked for again are only a rehearsal, and leave the note as it was', () => {
    mkdirSync(join(folder, 'bots'))
    noteOpeningAtStart(folder)
    vi.stubEnv('LUMA_FIRST_RUN', 'again')
    expect(noteOpeningAtStart(folder)).toBe(true)
    expect(firstRun()).toBe('rehearsal')
    noteOpeningPlayed(folder)
    expect(firstRun()).toBe('rehearsal')
    noteFirstRunDone(folder)
    expect([firstRun(), noted()]).toEqual(['no', { state: 'done' }])
  })
  it('asked for again where they are still due are the real ones', () => {
    vi.stubEnv('LUMA_FIRST_RUN', 'again')
    noteOpeningAtStart(folder)
    expect(firstRun()).toBe('yes')
  })
})
