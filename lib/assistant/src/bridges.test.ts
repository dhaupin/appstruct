import { describe, expect, it } from 'vitest'

import { bridgeSource, bridgeTools, isBridge, type BridgeLike } from './bridges.js'
import { createInbox } from './inbox.js'
import { createToolbelt } from './toolbelt.js'

const fakeBridge = (overrides: Partial<BridgeLike> = {}): BridgeLike => ({
  name: 'openhands',
  capabilities: { list: true, read: true, send: true, start: false, status: true },
  list: async () => [{ id: 'c1' }],
  read: async () => ({ messages: [], cursor: 'm0' }),
  send: async (id, message) => ({ id, ok: true, message }),
  status: async (id) => ({ id, running: false }),
  ...overrides,
})

describe('bridges as tools', () => {
  it('makes one tool per declared capability and skips the ones it does not have', () => {
    const names = bridgeTools(fakeBridge()).map((tool) => tool.name)
    expect(names).toEqual(['bridge.openhands.list', 'bridge.openhands.read', 'bridge.openhands.send', 'bridge.openhands.status'])
    expect(names).not.toContain('bridge.openhands.start')
  })

  it('marks every bridge tool as needing bridgestruct, so an absent peer refuses it', () => {
    expect(bridgeTools(fakeBridge()).every((tool) => tool.peer === 'bridgestruct')).toBe(true)
  })

  it('a dry run says how many characters it would send and sends nothing', async () => {
    let sent = 0
    const bridge = fakeBridge({
      send: async (id, message) => {
        sent += 1
        return { id, ok: true, message }
      },
    })
    const belt = createToolbelt(bridgeTools(bridge))
    const planned = await belt.plan('bridge.openhands.send', { id: 'c1', message: 'hello there' })
    expect(planned.ok).toBe(true)
    expect(planned.plan?.summary).toBe('send 11 character(s) to conversation c1 on openhands')
    expect(sent).toBe(0)

    await belt.call('bridge.openhands.send', { id: 'c1', message: 'hello there' })
    expect(sent).toBe(1)
  })

  it('refuses a call with no conversation id, as a result not a throw', async () => {
    const belt = createToolbelt(bridgeTools(fakeBridge()))
    const result = await belt.call('bridge.openhands.read', {})
    expect(result.ok).toBe(false)
    expect(result.reason).toMatch(/a conversation id is required/)
  })

  it('refuses to build tools from something that is not a bridge', () => {
    expect(() => bridgeTools({ name: 'x' } as BridgeLike)).toThrow(/needs a bridge/)
    expect(isBridge({ name: 'x' })).toBe(false)
    expect(isBridge(fakeBridge())).toBe(true)
  })
})

describe('a bridge as an inbox source', () => {
  it('turns each message into one wake, and the inbox wakes once for it', async () => {
    const messages = [{ id: 'm1', text: 'first' }, { id: 'm2', text: 'second' }]
    const bridge = fakeBridge({ read: async () => ({ messages, cursor: 'm2' }) })
    const inbox = createInbox({ sources: [bridgeSource(bridge, 'c1')] })
    const drained = await inbox.drain()
    expect(drained.map((wake) => wake.id)).toEqual(['m1', 'm2'])
    expect(drained[0]).toMatchObject({ kind: 'bridge', thread: 'c1', text: 'first' })
    expect(await inbox.drain()).toHaveLength(0)
  })

  it('advances the cursor so the next read asks for what arrived after it', async () => {
    const cursors: (string | undefined)[] = []
    const bridge = fakeBridge({
      read: async (_id, options) => {
        cursors.push(options?.cursor)
        return { messages: [{ id: 'm2', text: 'second' }], cursor: 'm2' }
      },
    })
    const source = bridgeSource(bridge, 'c1', { cursor: 'm1' })
    await source()
    await source()
    expect(cursors).toEqual(['m1', 'm2'])
  })

  it('keeps the cursor where it was when the read throws, so nothing is skipped', async () => {
    let fail = true
    const cursors: (string | undefined)[] = []
    const bridge = fakeBridge({
      read: async (_id, options) => {
        cursors.push(options?.cursor)
        if (fail) throw new Error('the service is down')
        return { messages: [{ id: 'm2', text: 'second' }], cursor: 'm2' }
      },
    })
    const source = bridgeSource(bridge, 'c1', { cursor: 'm1' })
    await expect(source()).rejects.toThrow(/service is down/)
    fail = false
    await source()
    expect(cursors).toEqual(['m1', 'm1'])
  })

  it('refuses a bridge that cannot read', () => {
    expect(() => bridgeSource(fakeBridge({ read: undefined, capabilities: { list: true } }), 'c1')).toThrow(/cannot read/)
  })
})
