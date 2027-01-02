import { describe, expect, it } from 'vitest'
import {
  formatHumanKey,
  formatSlotKey,
  isAmbiguousLane,
  isLane,
  isLink,
  keyOrder,
  mintKeys,
  mintSlotKeys,
  parseIdConfig,
  parseKey,
  rootLane,
} from './key.js'
import { parseLane } from './store.js'

const row = (id: string) => `| ${id} | a task | todo | - | 2026-12-20 | - |`

describe('lane paths', () => {
  it('parses a key in a two-segment lane, and tells it apart from a human key', () => {
    expect(parseKey('T052-PAY-STRIPE-EJ2DK')).toEqual({
      family: 'serial',
      number: '052',
      lane: 'PAY-STRIPE',
      nonce: 'EJ2DK',
      id: 'T052-PAY-STRIPE-EJ2DK',
    })
    expect(parseKey('T052-PAY-STRIPE')).toEqual({
      family: 'human',
      number: '052',
      lane: 'PAY-STRIPE',
      id: 'T052-PAY-STRIPE',
    })
  })

  it('parses a slot key in a deep lane without losing the slot', () => {
    const key = parseKey('T0FX1J-PAY-STRIPE-CHARGE-ZMZJX')
    expect(key?.family).toBe('slot')
    expect(key?.slot).toBe('0FX1J')
    expect(key?.lane).toBe('PAY-STRIPE-CHARGE')
    expect(key?.nonce).toBe('ZMZJX')
  })

  it('takes a trailing five-character base32 segment for a nonce, always', () => {
    // This is the ambiguity, resolved by one rule rather than a guess: a lane
    // whose last segment looks like that cannot be read back, so it is refused
    // where it is declared instead of misread later.
    expect(parseKey('T052-PAY-ZMZJX')?.family).toBe('serial')
    expect(parseKey('T052-PAY-ZMZJX')?.lane).toBe('PAY')
    expect(isAmbiguousLane('PAY-ZMZJX')).toBe(true)
    expect(isAmbiguousLane('PAY-STRIPE')).toBe(false)
    expect(isAmbiguousLane('PAY')).toBe(false)
  })

  it('refuses to mint into an ambiguous lane, and says why', () => {
    expect(() => mintKeys('PAY-ZMZJX', [])).toThrow(/nonce-shaped/)
    expect(() => mintSlotKeys('PAY-ZMZJX', [])).toThrow(/nonce-shaped/)
  })

  it('accepts a lane path but not a lowercase or empty segment', () => {
    expect(isLane('PAY-STRIPE-CHARGE')).toBe(true)
    expect(isLane('PAY-stripe')).toBe(false)
    expect(isLane('PAY--STRIPE')).toBe(false)
    expect(isLane('-PAY')).toBe(false)
  })

  it('reports an ambiguous lane file, and reads a nested one', () => {
    const good = parseLane('PAY-STRIPE', `# PAY-STRIPE\n\n| id | title | status | owner | updated | links |\n| --- | --- | --- | --- | --- | --- |\n${row('T052-PAY-STRIPE-EJ2DK')}`)
    expect(good.problems).toEqual([])
    expect(good.tasks[0].id).toBe('T052-PAY-STRIPE-EJ2DK')

    const bad = parseLane('PAY-ZMZJX', '# PAY-ZMZJX\n')
    expect(bad.problems.map((problem) => problem.code)).toContain('ambiguous-lane')
  })

  it('refuses a row whose key claims a lane the file is not (the truncated nonce)', () => {
    // `T052-PAY-EJ2D` is a shape-valid *human* key in lane PAY-EJ2D. In PAY.md it
    // is a wrong lane, which is the net that makes a typo a refusal.
    const parsed = parseLane('PAY', `# PAY\n\n| id | title | status | owner | updated | links |\n| --- | --- | --- | --- | --- | --- |\n${row('T052-PAY-EJ2D')}`)
    expect(parsed.problems.map((problem) => problem.code)).toContain('wrong-lane')
  })

  it('is a link in either family', () => {
    expect(isLink('T052-PAY-STRIPE-EJ2DK')).toBe(true)
    expect(isLink('T052-PAY-STRIPE')).toBe(true)
    expect(isLink('vant:T052-PAY-STRIPE')).toBe(true)
  })

  it('orders nested lanes by number, not by path length', () => {
    expect(['T012-PAY-STRIPE', 'T010-PAY', 'T011-PAY-CORE'].sort(keyOrder)).toEqual([
      'T010-PAY',
      'T011-PAY-CORE',
      'T012-PAY-STRIPE',
    ])
  })
})

describe('the human family', () => {
  it('mints without a nonce, after the highest number in the lane', () => {
    expect(mintKeys('PAY', ['T001-PAY', 'T002-PAY-ABCDE'], { family: 'human' })).toEqual(['T003-PAY'])
    expect(formatHumanKey(3, 'PAY')).toBe('T003-PAY')
  })

  it('counts per path when asked, so sibling leaves do not share a counter', () => {
    const existing = ['T005-PAY-STRIPE']
    expect(mintKeys('PAY-CORE', existing, { family: 'human', numbers: 'path' })).toEqual(['T001-PAY-CORE'])
    // `lane` counts under the root, so a sibling leaf's 005 is the counter
    expect(mintKeys('PAY-CORE', existing, { family: 'human', numbers: 'lane' })).toEqual(['T006-PAY-CORE'])
    expect(rootLane('PAY-STRIPE-CHARGE')).toBe('PAY')
  })

  it('refuses to mint the slot family from a counter', () => {
    expect(() => mintKeys('PAY', [], { family: 'slot' })).toThrow(/slot family mints from a clock/)
  })

  it('round-trips a slot key in a nested lane', () => {
    const [key] = mintSlotKeys('PAY-STRIPE', [], {
      now: new Date('2026-12-28T07:00:10Z'),
      nonce: () => 'AAAAA',
    })
    expect(parseKey(key)?.lane).toBe('PAY-STRIPE')
    expect(key).toBe(formatSlotKey(parseKey(key)!.slot!, 'PAY-STRIPE', 'AAAAA'))
  })
})

describe('tasks.config.json, v2', () => {
  it('reads family, accepts and path numbering', () => {
    expect(parseIdConfig({ id: { family: 'human', accepts: ['human', 'serial'], numbers: 'path' } })).toEqual({
      family: 'human',
      accepts: ['human', 'serial'],
      epoch: '2026-01-01',
      numbers: 'path',
      tags: [],
    })
  })

  it('widens accepts with the minted family when only family is set', () => {
    expect(parseIdConfig({ id: { family: 'human' } }).accepts).toEqual(['human'])
  })

  it('refuses two answers to one question', () => {
    expect(() => parseIdConfig({ id: { family: 'slot', mode: 'diff' } })).toThrow(/two answers/)
  })

  it('keeps the mode alias for one release, mapped onto the new names', () => {
    expect(parseIdConfig({ id: { mode: 'diff' } }).family).toBe('slot')
    expect(parseIdConfig({ id: { mode: 'serial' } }).family).toBe('serial')
  })

  it('refuses an epoch a counter does not need', () => {
    expect(() => parseIdConfig({ id: { family: 'serial', epoch: '2026-02-01' } })).toThrow(/only means something to the slot family/)
    expect(parseIdConfig({ id: { family: 'slot', epoch: '2026-02-01' } }).epoch).toBe('2026-02-01')
  })

  it('refuses an accepts list it cannot trust', () => {
    expect(() => parseIdConfig({ id: { accepts: [] } })).toThrow(/non-empty array/)
    expect(() => parseIdConfig({ id: { accepts: ['legacy'] } })).toThrow(/families are slot, serial, human/)
    expect(parseIdConfig({ id: { accepts: ['human', 'human'] } }).accepts).toEqual(['human'])
  })
})

describe('profiles', () => {
  it('resolves a name into the knobs it stands for', () => {
    expect(parseIdConfig({ id: { profile: 'solo' } })).toEqual({
      family: 'human',
      accepts: ['human'],
      epoch: '2026-01-01',
      numbers: 'lane',
      tags: [],
    })
    expect(parseIdConfig({ id: { profile: 'team' } }).family).toBe('serial')
    expect(parseIdConfig({ id: { profile: 'fleet' } }).family).toBe('slot')
  })

  it('lets a knob beside the profile win, because a profile is a default', () => {
    const config = parseIdConfig({ id: { profile: 'solo', family: 'serial' } })
    expect(config.family).toBe('serial')
    // The profile's other knobs stay: it said how numbers are counted, and the
    // caller only overrode which family is minted.
    expect(config.numbers).toBe('lane')
    expect(config.accepts).toEqual(['serial'])
  })

  it('refuses a profile it does not know, by name', () => {
    expect(() => parseIdConfig({ id: { profile: 'org' } })).toThrow(/id.profile must be "solo", "team" or "fleet"/)
  })

  it('carries the profile into the epoch rule', () => {
    expect(parseIdConfig({ id: { profile: 'fleet', epoch: '2026-02-01' } }).epoch).toBe('2026-02-01')
    expect(() => parseIdConfig({ id: { profile: 'solo', epoch: '2026-02-01' } })).toThrow(/slot family/)
  })
})
