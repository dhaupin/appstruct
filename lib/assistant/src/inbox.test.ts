import { describe, expect, it } from 'vitest'

import { createInbox, createMemorySeen, wakeKey, type Wake } from './inbox.js'

const chat = (id: string): Wake => ({ id, kind: 'chat', text: `chat ${id}` })

describe('inbox', () => {
  it('wakes once for one event, even when two sources report it', async () => {
    const inbox = createInbox({ sources: [() => chat('c1'), () => [chat('c1')]] })
    expect((await inbox.drain()).map((wake) => wake.id)).toEqual(['c1'])
  })

  it('does not wake again on a second poll of the same event', async () => {
    let polls = 0
    const inbox = createInbox({
      sources: [
        () => {
          polls += 1
          return chat('c1')
        },
      ],
    })
    expect(await inbox.drain()).toHaveLength(1)
    expect(await inbox.drain()).toHaveLength(0)
    expect(polls).toBe(2)
  })

  it('keeps two kinds apart, so a chat and a schedule with one id are two wakes', async () => {
    const inbox = createInbox({ sources: [() => [chat('7'), { id: '7', kind: 'schedule' }]] })
    const drained = await inbox.drain()
    expect(drained.map((wake) => wakeKey(wake.kind, wake.id))).toEqual(['chat:7', 'schedule:7'])
  })

  it('peek leaves the event for the drain that follows', async () => {
    const inbox = createInbox({ sources: [() => chat('c1')] })
    expect(await inbox.peek()).toHaveLength(1)
    expect(await inbox.drain()).toHaveLength(1)
    expect(await inbox.drain()).toHaveLength(0)
  })

  it('refuses a wake with no id instead of minting one', async () => {
    const inbox = createInbox({ sources: [() => ({ kind: 'app', text: 'no id' }) as unknown as Wake] })
    await expect(inbox.drain()).rejects.toThrow(/cannot be deduped/)
  })

  it('remembers across inboxes when the caller supplies the seen store', async () => {
    const seen = createMemorySeen()
    const first = createInbox({ sources: [() => chat('c1')], seen })
    const second = createInbox({ sources: [() => chat('c1')], seen })
    expect(await first.drain()).toHaveLength(1)
    expect(await second.drain()).toHaveLength(0)
  })

  it('names the source that threw', async () => {
    const inbox = createInbox({
      sources: [
        () => null,
        () => {
          throw new Error('the queue is down')
        },
      ],
    })
    await expect(inbox.drain()).rejects.toThrow(/source 1 failed: the queue is down/)
  })

  it('takes a plain function as a source, which is how a schedule arrives', async () => {
    const inbox = createInbox({ sources: [() => ({ id: 'nightly-2026-12-31', kind: 'schedule', text: 'nightly' })] })
    expect((await inbox.drain())[0].kind).toBe('schedule')
  })
})
