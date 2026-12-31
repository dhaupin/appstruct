import { describe, expect, it } from 'vitest'

import { createMemoryReceipts, stopwatch } from './receipts.js'

const base = { what: 'memory.set', at: '2026-12-31T00:00:00.000Z', ms: 1, ok: true } as const

describe('receipts', () => {
  it('keeps what happened, to where, how long, and whether it was ok', () => {
    const receipts = createMemoryReceipts()
    receipts.write({ ...base, kind: 'tool', where: 'memory:deploy-key' })
    const [receipt] = receipts.list()
    expect(receipt).toMatchObject({ kind: 'tool', what: 'memory.set', where: 'memory:deploy-key', ok: true, ms: 1 })
  })

  it('filters by kind, thread and outcome', () => {
    const receipts = createMemoryReceipts()
    receipts.write({ ...base, kind: 'tool', thread: 'main' })
    receipts.write({ ...base, kind: 'loop', thread: 'main', ok: false, code: 'runner/looping' })
    receipts.write({ ...base, kind: 'tool', thread: 'other' })

    expect(receipts.list({ kind: 'loop' })).toHaveLength(1)
    expect(receipts.list({ thread: 'main' })).toHaveLength(2)
    expect(receipts.list({ ok: false })).toHaveLength(1)
    expect(receipts.list({ since: '2026-12-31T00:00:00.000Z' })).toHaveLength(3)
    expect(receipts.list({ since: '2027-01-01T00:00:00.000Z' })).toHaveLength(0)
  })

  it('keeps the newest receipts when it is full, so a long session stays readable', () => {
    const receipts = createMemoryReceipts({ keep: 2 })
    receipts.write({ ...base, kind: 'tool', what: 'first' })
    receipts.write({ ...base, kind: 'tool', what: 'second' })
    receipts.write({ ...base, kind: 'tool', what: 'third' })
    expect(receipts.list().map((receipt) => receipt.what)).toEqual(['second', 'third'])
  })

  it('measures a duration on a monotonic clock, so it cannot come back negative', async () => {
    const watch = stopwatch()
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(watch.elapsed()).toBeGreaterThanOrEqual(0)
  })

  it('clears', () => {
    const receipts = createMemoryReceipts()
    receipts.write({ ...base, kind: 'tool' })
    receipts.clear()
    expect(receipts.list()).toHaveLength(0)
  })
})
