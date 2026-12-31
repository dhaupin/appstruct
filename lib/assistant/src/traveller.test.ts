import { describe, expect, it } from 'vitest'

import { refusal } from './refusals.js'
import {
  TravellerShapeError,
  readTraveller,
  travellerPolicy,
  travellerRefusal,
  type Traveller,
} from './traveller.js'

const tool = (name: string, object?: string) => ({ name, object })

/**
 * A vant `tr/1` envelope carrying a pipestruct permission set.
 *
 * This is the fixture the contract is proved against: the envelope fields vant
 * puts on a traveller (`tr`, `sub` with org/role/team/agent), a permission set
 * keyed by tool name with the objects and operations each one covers, a budget
 * and a lease. Nothing here is invented by the frame - each field is read by
 * name, and a field the frame does not recognise is simply not read.
 */
const vant = () => ({
  tr: '1',
  sub: { id: 'buffy', org: 'creadev', role: 'maintainer', team: 'assist', agent: 'buffy-01' },
  permissions: {
    'assistant.send': { objects: ['thread:main'], ops: ['send'] },
    'memory.*': true,
    'assistant.pr': false,
  },
  budget: { limit: 10, used: 3, unit: 'calls' },
  lease: { id: 'lease-7', expiresAt: '2027-01-01T00:00:00Z' },
})

describe('readTraveller', () => {
  it('places a vant tr/1 envelope and reads who it speaks for', () => {
    const traveller = readTraveller(vant())
    expect(traveller.kind).toBe('vant/tr-1')
    expect(traveller.identity).toEqual({ id: 'buffy', org: 'creadev', role: 'maintainer', team: 'assist', agent: 'buffy-01' })
    expect(traveller.budget).toEqual({ limit: 10, used: 3, unit: 'calls' })
    expect(traveller.lease).toEqual({ id: 'lease-7', expiresAt: '2027-01-01T00:00:00Z' })
  })

  it('reads a pipestruct registry through its own accessors', () => {
    const entries = new Map<string, unknown>([
      ['assistant.comment', true],
      ['assistant.send', { objects: ['thread:main'] }],
    ])
    const traveller = readTraveller({
      id: 'buffy',
      org: 'creadev',
      role: 'maintainer',
      registry: {
        has: (name: string) => entries.has(name),
        get: (name: string) => entries.get(name),
        keys: () => [...entries.keys()],
      },
    })
    expect(traveller.kind).toBe('pipestruct/traveller')
    expect(traveller.allows({ tool: 'assistant.comment' })).toEqual({ verdict: 'allow' })
    expect(traveller.allows({ tool: 'assistant.send', object: 'thread:main' })).toEqual({ verdict: 'allow' })
    expect(traveller.allows({ tool: 'assistant.send', object: 'thread:other' })).toEqual({ verdict: 'deny', why: 'object' })
    expect(traveller.allows({ tool: 'assistant.merge' })).toEqual({ verdict: 'unplaced' })
  })

  it('reads a bridgestruct org/role policy with a lease and a budget under policy', () => {
    const traveller = readTraveller({
      traveller: { id: 'buffy', org: 'creadev', role: 'reviewer' },
      policy: {
        org: 'creadev',
        role: 'reviewer',
        lease: { id: 'l-1', expiresAt: '2027-01-01T00:00:00Z' },
        budget: { limit: 4, used: 1, unit: 'prs' },
      },
      grants: [{ tool: 'assistant.pr', objects: ['dhaupin/appstruct'] }],
    })
    expect(traveller.kind).toBe('bridgestruct/policy')
    expect(traveller.identity).toMatchObject({ id: 'buffy', org: 'creadev', role: 'reviewer' })
    expect(traveller.lease?.id).toBe('l-1')
    expect(traveller.budget?.limit).toBe(4)
    expect(traveller.allows({ tool: 'assistant.pr', object: 'dhaupin/appstruct' })).toEqual({ verdict: 'allow' })
    expect(traveller.allows({ tool: 'assistant.pr', object: 'other/repo' })).toEqual({ verdict: 'deny', why: 'object' })
  })

  it('keeps the minimal can(tool) contract, passing the name first and the ask second', () => {
    const seen: string[] = []
    const traveller = readTraveller({
      id: 'buffy',
      can: (name: string, ask: { object?: string }) => {
        seen.push(`${name}|${ask.object ?? '-'}`)
        return name !== 'fs.write'
      },
    })
    expect(traveller.kind).toBe('minimal')
    expect(traveller.allows({ tool: 'fs.read' })).toEqual({ verdict: 'allow' })
    expect(traveller.allows({ tool: 'fs.write' })).toEqual({ verdict: 'deny', why: 'tool' })
    expect(seen).toEqual(['fs.read|-', 'fs.write|-'])
  })

  it('refuses what it cannot place, by name, instead of reading it as allow', () => {
    const cases: [unknown, string][] = [
      [null, 'traveller/unrecognised'],
      ['buffy', 'traveller/unrecognised'],
      [{ name: 'buffy' }, 'traveller/unrecognised'],
      [{ can: () => true }, 'traveller/no-identity'],
      [{ permissions: { 'memory.*': true } }, 'traveller/no-identity'],
    ]
    for (const [value, code] of cases) {
      let caught: unknown
      try {
        readTraveller(value)
      } catch (error) {
        caught = error
      }
      expect(caught).toBeInstanceOf(TravellerShapeError)
      expect((caught as TravellerShapeError).code).toBe(code)
    }
  })

  it('maps a shape error back to the same refusal, so a caller can branch on the code', () => {
    try {
      readTraveller({ name: 'mute' })
    } catch (error) {
      expect(travellerRefusal(error)).toEqual(refusal('traveller/unrecognised', (error as TravellerShapeError).detail))
    }
  })
})

describe('travellerPolicy', () => {
  it('lets a permitted tool through and names the tool it refuses', () => {
    const policy = travellerPolicy(vant(), { now: () => Date.parse('2026-12-31T00:00:00Z') })
    expect(policy.check(tool('memory.set')).ok).toBe(true)
    expect(policy.check(tool('assistant.pr'))).toMatchObject({ ok: false, code: 'traveller/not-permitted' })
  })

  it('refuses a tool the permission set never mentions, as unplaced rather than denied', () => {
    const policy = travellerPolicy(vant(), { now: () => Date.parse('2026-12-31T00:00:00Z') })
    expect(policy.check(tool('fs.write'))).toMatchObject({ ok: false, code: 'traveller/no-permission' })
  })

  it('refuses an object the traveller does not cover, and allows the one it names', () => {
    const policy = travellerPolicy(vant(), { now: () => Date.parse('2026-12-31T00:00:00Z') })
    expect(policy.check(tool('assistant.send', 'thread:main')).ok).toBe(true)
    expect(policy.check(tool('assistant.send', 'thread:other'))).toMatchObject({
      ok: false,
      code: 'traveller/unknown-object',
    })
  })

  it('refuses an expired lease before it asks anything else', () => {
    const policy = travellerPolicy(vant(), { now: () => Date.parse('2027-06-01T00:00:00Z') })
    expect(policy.check(tool('memory.set'))).toMatchObject({ ok: false, code: 'traveller/lease-expired' })
  })

  it('refuses a lease stamp that will not parse, rather than treating it as live', () => {
    const traveller = { ...vant(), lease: { id: 'lease-7', expiresAt: 'soon' } }
    const policy = travellerPolicy(traveller, { now: () => Date.parse('2026-12-31T00:00:00Z') })
    expect(policy.check(tool('memory.set'))).toMatchObject({ ok: false, code: 'traveller/lease-expired' })
    expect(policy.check(tool('memory.set')).reason).toMatch(/does not parse/)
  })

  it('refuses when the budget cannot cover one more call', () => {
    const spent = { ...vant(), budget: { limit: 10, used: 10, unit: 'calls' } }
    const policy = travellerPolicy(spent, { now: () => Date.parse('2026-12-31T00:00:00Z') })
    expect(policy.check(tool('memory.set'))).toMatchObject({ ok: false, code: 'traveller/budget-exhausted' })

    const roomy = travellerPolicy(vant(), { now: () => Date.parse('2026-12-31T00:00:00Z'), cost: () => 8 })
    expect(roomy.check(tool('memory.set'))).toMatchObject({ ok: false, code: 'traveller/budget-exhausted' })
  })

  it('refuses a traveller that speaks for another org or holds another role', () => {
    const now = () => Date.parse('2026-12-31T00:00:00Z')
    expect(travellerPolicy(vant(), { now, require: { org: 'other' } }).check(tool('memory.set'))).toMatchObject({
      ok: false,
      code: 'traveller/org-mismatch',
    })
    expect(travellerPolicy(vant(), { now, require: { role: 'owner' } }).check(tool('memory.set'))).toMatchObject({
      ok: false,
      code: 'traveller/role-mismatch',
    })
    expect(travellerPolicy(vant(), { now, require: { org: 'creadev', role: 'maintainer', team: 'assist' } }).check(tool('memory.set')).ok).toBe(true)
  })

  it('reads an already-read traveller without reading it twice', () => {
    const traveller: Traveller = readTraveller(vant())
    const policy = travellerPolicy(traveller, { now: () => Date.parse('2026-12-31T00:00:00Z') })
    expect(policy.check(tool('memory.get')).ok).toBe(true)
  })
})
