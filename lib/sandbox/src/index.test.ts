import { describe, expect, it } from 'vitest'
import { Sandbox } from './index'

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms))

describe('Sandbox', () => {
  it('returns what the operation returns', async () => {
    const s = new Sandbox()
    await expect(s.read(async () => 'read-result')).resolves.toBe('read-result')
    await expect(s.write(async () => ({ ok: true }))).resolves.toEqual({ ok: true })
  })

  it('propagates the failure and keeps the counter honest', async () => {
    const s = new Sandbox()
    await expect(s.read(async () => { throw new Error('boom') })).rejects.toThrow('boom')
    expect(s.getStatus().readCount).toBe(1)
  })

  it('refuses a read past the quota', async () => {
    const s = new Sandbox({ readQuota: 1 })
    await s.read(async () => 1)
    await expect(s.read(async () => 2)).rejects.toThrow(/Read quota exceeded/)
    expect(s.canRead()).toBe(false)
  })

  it('refuses a write past the quota', async () => {
    const s = new Sandbox({ writeQuota: 1 })
    await s.write(async () => 1)
    await expect(s.write(async () => 2)).rejects.toThrow(/Write quota exceeded/)
    expect(s.canWrite()).toBe(false)
  })

  it('counts reads and writes separately', async () => {
    const s = new Sandbox()
    await s.read(async () => 1)
    await s.read(async () => 1)
    await s.write(async () => 1)
    const status = s.getStatus()
    expect(status).toMatchObject({ readCount: 2, writeCount: 1, agentId: 'default' })
  })

  it('holds concurrency to maxConcurrent', async () => {
    const s = new Sandbox({ maxConcurrent: 2 })
    let live = 0
    let peak = 0
    const task = () =>
      s.read(async () => {
        live++
        peak = Math.max(peak, live)
        await tick(10)
        live--
      })
    await Promise.all([task(), task(), task(), task()])
    expect(peak).toBeLessThanOrEqual(2)
  })

  it('reset clears the counters without touching the quotas', async () => {
    const s = new Sandbox({ readQuota: 2 })
    await s.read(async () => 1)
    await s.read(async () => 1)
    s.reset()
    expect(s.getStatus()).toMatchObject({ readCount: 0, writeCount: 0, readQuota: 2 })
    await expect(s.read(async () => 1)).resolves.toBe(1)
  })
})
