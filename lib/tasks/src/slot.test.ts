import { describe, expect, it } from 'vitest'
import {
  DEFAULT_EPOCH,
  KEY_RE,
  formatSlotKey,
  isKey,
  keyOrder,
  mintSlotKeys,
  mintKeys,
  parseIdConfig,
  parseKey,
  scanKeys,
  slotFor,
} from './key.js'
import { formatLane, parseLane } from './store.js'
import { addTask } from './mutate.js'
import { validateStore } from './validate.js'

const at = (iso: string): Date => new Date(iso)

describe('slot keys', () => {
  it('mints two keys in the same minute without either agent seeing the other', () => {
    const mine = mintSlotKeys('CORE', [], { now: at('2026-12-28T07:00:10Z'), nonce: () => 'AAAAA' })
    const theirs = mintSlotKeys('CORE', [], { now: at('2026-12-28T07:00:50Z'), nonce: () => 'BBBBB' })
    expect(mine).toEqual(['T0FW24-CORE-AAAAA'])
    expect(theirs).toEqual(['T0FW24-CORE-BBBBB'])
    expect(mine[0]).not.toBe(theirs[0])
    // Nothing to renumber: the two keys are peers inside one slot.
    expect(parseKey(mine[0])?.slot).toBe(parseKey(theirs[0])?.slot)
  })

  it('round-trips a diff key through parse and format', () => {
    const key = parseKey('T0FW24-PAY-K7Q3R')
    expect(key).toEqual({ family: 'slot', slot: '0FW24', lane: 'PAY', nonce: 'K7Q3R', id: 'T0FW24-PAY-K7Q3R' })
    expect(formatSlotKey('0FW24', 'PAY', 'K7Q3R')).toBe('T0FW24-PAY-K7Q3R')
  })

  it('still parses a serial key as serial, including a five-digit number', () => {
    expect(parseKey('T052-PAY-EJ2DK')?.family).toBe('serial')
    expect(parseKey('T00123-PAY-EJ2DK')?.family).toBe('serial')
    expect(parseKey('T52-PAY-EJ2DK')).toBeNull()
  })

  it('finds both families when scanning text, not only the first key', () => {
    const text = 'T019-CACHE-11111 and T0FW24-PAY-K7Q3R, then T020-CACHE-22222'
    expect(scanKeys(text)).toEqual(['T019-CACHE-11111', 'T0FW24-PAY-K7Q3R', 'T020-CACHE-22222'])
    expect(KEY_RE.test('T0FW24-PAY-K7Q3R')).toBe(true)
  })

  it('refuses a clock before the epoch by name', () => {
    expect(() => slotFor(at('2025-12-31T23:59:00Z'))).toThrow(/before the epoch/)
  })

  it('refuses a clock past the slot horizon instead of wrapping to the start', () => {
    expect(() => slotFor(at('2095-01-01T00:00:00Z'), '2026-01-01')).toThrow(/past the slot horizon/)
  })

  it('refuses an epoch that would encode as an all-digit slot', () => {
    expect(() => slotFor(at('2026-01-01T00:05:00Z'), '2026-01-01')).toThrow(/all digits/)
  })

  it('refuses a bad epoch rather than minting a key nobody can decode', () => {
    expect(() => slotFor(at('2026-12-28T00:00:00Z'), 'yesterday')).toThrow(/YYYY-MM-DD/)
  })

  it('re-rolls a nonce that the store already holds, then gives up by name', () => {
    const taken = ['T0FW24-CORE-AAAAA']
    const rolls = ['AAAAA', 'AAAAA', 'BBBBB']
    expect(mintSlotKeys('CORE', taken, { now: at('2026-12-28T07:00:00Z'), nonce: () => rolls.shift() ?? 'ZZZZZ' })).toEqual([
      'T0FW24-CORE-BBBBB',
    ])
    expect(() => mintSlotKeys('CORE', taken, { now: at('2026-12-28T07:00:00Z'), nonce: () => 'AAAAA' })).toThrow(/no free nonce/)
  })

  it('mints a run of keys in one slot with distinct ids', () => {
    const keys = mintSlotKeys('CORE', [], { count: 3, now: at('2026-12-28T07:00:00Z') })
    expect(new Set(keys).size).toBe(3)
  })

  it('refuses a lane that is not a lane', () => {
    expect(() => mintSlotKeys('core', [])).toThrow(/lane must match/)
  })
})

describe('ordering across families', () => {
  it('sorts serial first, then diff by slot', () => {
    const keys = ['T0FW25-CORE-BBBBB', 'T002-CORE-AAAAA', 'T0FW24-CORE-ZZZZZ', 'T001-CORE-AAAAA']
    expect([...keys].sort(keyOrder)).toEqual(['T001-CORE-AAAAA', 'T002-CORE-AAAAA', 'T0FW24-CORE-ZZZZZ', 'T0FW25-CORE-BBBBB'])
  })

  it('accepts a lane file whose rows mix both families', () => {
    const rows = [
      '| T001-CORE-AAAAA | serial row | done | - | 2026-12-20 | - |',
      '| T0FW24-CORE-BBBBB | diff row | todo | - | 2026-12-28 | - |',
    ]
    const text = ['# CORE', '', '| id | title | status | owner | updated | links |', '| --- | --- | --- | --- | --- | --- |', ...rows, ''].join('\n')
    const parsed = parseLane('CORE', text)
    expect(parsed.problems).toEqual([])
    expect(parsed.tasks.map((task) => task.id)).toEqual(['T001-CORE-AAAAA', 'T0FW24-CORE-BBBBB'])
  })

  it('refuses a row that is out of slot order and formats it back into order', () => {
    const rows = [
      '| T0FW25-CORE-AAAAA | later | todo | - | 2026-12-28 | - |',
      '| T0FW24-CORE-BBBBB | earlier | todo | - | 2026-12-28 | - |',
    ]
    const text = ['# CORE', '', '| id | title | status | owner | updated | links |', '| --- | --- | --- | --- | --- | --- |', ...rows, ''].join('\n')
    expect(parseLane('CORE', text).problems.map((problem) => problem.code)).toEqual(['row-order'])
    const formatted = formatLane('CORE', parseLane('CORE', text).tasks)
    expect(formatted.indexOf('T0FW24-CORE-BBBBB')).toBeLessThan(formatted.indexOf('T0FW25-CORE-AAAAA'))
  })
})

describe('validation across families', () => {
  const lane = (rows: string[], name = 'CORE'): string =>
    [`# ${name}`, '', '| id | title | status | owner | updated | links |', '| --- | --- | --- | --- | --- | --- |', ...rows, ''].join('\n')

  it('does not call two diff keys in one slot a collision', () => {
    const report = validateStore([{ lane: 'CORE', text: lane(['| T0FW24-CORE-AAAAA | one | todo | - | - | - |', '| T0FW24-CORE-BBBBB | two | todo | - | - | - |']) }])
    expect(report.problems).toEqual([])
    expect(report.tasks).toHaveLength(2)
  })

  it('still refuses one serial number claimed twice, across lanes', () => {
    const report = validateStore([
      { lane: 'CORE', text: lane(['| T019-CORE-AAAAA | one | todo | - | - | - |']) },
      { lane: 'PAY', text: lane(['| T019-PAY-BBBBB | two | todo | - | - | - |'], 'PAY') },
    ])
    expect(report.problems.map((problem) => problem.code)).toEqual(['number-collision'])
  })

  it('refuses the same diff key twice', () => {
    const report = validateStore([{ lane: 'CORE', text: lane(['| T0FW24-CORE-AAAAA | one | todo | - | - | - |', '| T0FW24-CORE-AAAAA | again | todo | - | - | - |']) }])
    expect(report.problems.map((problem) => problem.code)).toContain('duplicate-id')
  })
})

describe('addTask mints the configured family', () => {
  it('mints a diff key when asked, and a serial key when not', () => {
    const diff = addTask([], { lane: 'CORE', title: 'x', existing: [], id: { family: 'slot', now: at('2026-12-28T07:00:00Z'), nonce: () => 'AAAAA' } })
    expect(diff.task.id).toBe('T0FW24-CORE-AAAAA')
    const serial = addTask([], { lane: 'CORE', title: 'y', existing: [], id: { family: 'serial' } })
    expect(parseKey(serial.task.id)?.family).toBe('serial')
  })

  it('keeps minting serial keys by default so an unconfigured store is unchanged', () => {
    expect(mintKeys('CORE', [], { nonce: () => 'AAAAA' })).toEqual(['T001-CORE-AAAAA'])
  })
})

describe('tasks.config.json', () => {
  it('reads an absent config as serial, the pre-existing behaviour', () => {
    expect(parseIdConfig({})).toEqual({ family: 'serial', accepts: ['serial'], epoch: DEFAULT_EPOCH, numbers: 'global', tags: [] })
  })

  it('reads a diff config', () => {
    expect(parseIdConfig({ id: { family: 'slot', epoch: '2026-02-01' } })).toEqual({
      family: 'slot',
      accepts: ['slot'],
      epoch: '2026-02-01',
      numbers: 'global',
      tags: [],
    })
  })

  it('refuses a misspelled mode rather than silently minting serial keys', () => {
    expect(() => parseIdConfig({ id: { mode: 'dff' } }, 'labs/tasks/tasks.config.json')).toThrow(/must be "serial" or "diff"/)
  })

  it('refuses an unknown id key, so a typo is not a default', () => {
    expect(() => parseIdConfig({ id: { family: 'slot', eopch: '2026-01-01' } })).toThrow(/unknown id key/)
  })

  it('refuses an epoch that is not a real date', () => {
    expect(() => parseIdConfig({ id: { epoch: '2026-02-30' } })).toThrow(/real YYYY-MM-DD/)
  })

  it('refuses a config that is not an object', () => {
    expect(() => parseIdConfig([] as unknown)).toThrow(/expected an object/)
  })
})

describe('isKey', () => {
  it('accepts both families and nothing else', () => {
    expect(isKey('T0FW24-PAY-K7Q3R')).toBe(true)
    expect(isKey('T052-PAY-EJ2DK')).toBe(true)
    expect(isKey('T2KG0-PAY-K7Q3R')).toBe(false)
    expect(isKey('see T052-PAY-EJ2DK')).toBe(false)
  })
})
