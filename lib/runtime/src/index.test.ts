import { describe, expect, it } from 'vitest'
import { act, getStatus, init, isInitialized, state, think } from './index'

describe('runtime', () => {
  it('refuses to work before init', async () => {
    await expect(think('anything')).rejects.toThrow(/not initialized/)
  })

  it('initializes once and reports it', async () => {
    await expect(init()).resolves.toEqual({ ok: true })
    expect(isInitialized()).toBe(true)
    await expect(init()).resolves.toEqual({ ok: true })
  })

  it('thinks and acts, counting both', async () => {
    await init()
    const before = state()
    expect(await think('what time is it?')).toBe('Thought about: what time is it?')
    expect(await act({ type: 'log', message: 'hello' })).toEqual({ success: true })
    expect(state()).toBe((before ?? 0) + 2)
  })

  it('reports sandbox status in getStatus', async () => {
    await init()
    const status = getStatus()
    expect(status).toMatchObject({ initialized: true })
    expect(status.sandbox).toBeDefined()
    expect(typeof status.uptime).toBe('number')
  })
})
