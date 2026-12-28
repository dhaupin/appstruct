import { describe, expect, it } from 'vitest'
import { parseStamp, stamp } from 'timestruct'

import { dayOf } from './day.js'

describe('the day a row is filed under', () => {
  it('answers the day in the stamp own zone, not the UTC one', () => {
    const wall = stamp(new Date('2026-12-28T01:30:00Z'), 'America/New_York')
    expect(wall).toBe('2026-12-28T01:30:00Z (America/New_York 20:30, EST)')
    expect(dayOf(wall)).toBe('2026-12-27')
    expect(new Date('2026-12-28T01:30:00Z').toISOString().slice(0, 10)).toBe('2026-12-28')
  })

  it('moves the day at the zone midnight, not at the UTC one', () => {
    expect(dayOf('2026-12-28T04:59:00Z (America/New_York 23:59, EST)')).toBe('2026-12-27')
    expect(dayOf('2026-12-28T05:00:00Z (America/New_York 00:00, EST)')).toBe('2026-12-28')
  })

  it('answers the zone day for a zone east of UTC too', () => {
    expect(dayOf('2026-12-27T22:30:00Z (Asia/Tokyo 07:30, JST)')).toBe('2026-12-28')
  })

  it('refuses a string that is not a stamp rather than guessing a day', () => {
    expect(() => dayOf('2026-12-27')).toThrow('wall is not the two-half format')
    expect(() => dayOf('2026-12-27T20:30:00-05:00')).toThrow('wall is not the two-half format')
    expect(() => dayOf('2026-12-28T01:30:00Z (America/New_York 21:30, EST)')).toThrow(
      'America/New_York does not read 21:30 at 2026-12-28T01:30:00Z',
    )
    expect(() => dayOf('')).toThrow('wall is missing')
  })

  it('reads the process clock when no wall is given', () => {
    const before = new Date()
    const day = dayOf()
    expect(day).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(day).toBe(parseStamp(stamp())?.date)
    expect(Number.isNaN(new Date(`${day}T00:00:00Z`).getTime())).toBe(false)
    expect(new Date(`${day}T00:00:00Z`).getTime()).toBeLessThanOrEqual(before.getTime() + 86_400_000)
  })
})
