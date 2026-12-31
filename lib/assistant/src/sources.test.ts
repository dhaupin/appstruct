import { describe, expect, it } from 'vitest'

import { createInbox } from './inbox.js'
import { appWake, chatTurnWake, prUpdateWake, scheduleWake } from './sources.js'

describe('wake sources', () => {
  it('builds a schedule tick whose id is the job and the tick', () => {
    const wake = scheduleWake({ job: 'nightly', at: '2026-12-31T02:00:00Z' })
    expect(wake).toMatchObject({
      kind: 'schedule',
      id: 'nightly@2026-12-31T02:00:00Z',
      thread: 'schedule:nightly',
      text: 'the nightly schedule is due',
      payload: { job: 'nightly', at: '2026-12-31T02:00:00Z' },
    })
    expect(scheduleWake({ job: 'nightly', at: '2026-12-31T03:00:00Z' }).id).not.toBe(wake.id)
  })

  it('builds an app event whose id belongs to the app', () => {
    const wake = appWake({ app: 'store', id: 'evt-9', event: 'order.paid', at: '2026-12-31T02:00:00Z' })
    expect(wake).toMatchObject({
      kind: 'app',
      id: 'store:evt-9',
      thread: 'app:store',
      text: 'store reported order.paid',
      payload: { app: 'store', id: 'evt-9', event: 'order.paid' },
    })
  })

  it('builds a chat turn ending, keyed by conversation and turn', () => {
    const wake = chatTurnWake({ conversation: 'chat-7', turn: 4, endedAt: '2026-12-31T02:00:00Z', last: 'ship it' })
    expect(wake).toMatchObject({
      kind: 'chat',
      id: 'chat-7#4',
      thread: 'chat-7',
      text: 'turn 4 ended: ship it',
      payload: { conversation: 'chat-7', turn: 4, last: 'ship it' },
    })
  })

  it('builds a PR update with the small payload a person needs', () => {
    const wake = prUpdateWake({
      repo: 'dhaupin/appstruct',
      number: 130,
      action: 'merged',
      title: 'chore(assistant): 0.1.1',
      url: 'https://github.com/dhaupin/appstruct/pull/130',
    })
    expect(wake).toMatchObject({
      kind: 'pr',
      id: 'dhaupin/appstruct#130:merged',
      thread: 'pr:dhaupin/appstruct#130',
      text: 'PR dhaupin/appstruct#130 merged: chore(assistant): 0.1.1',
      payload: {
        repo: 'dhaupin/appstruct',
        number: 130,
        action: 'merged',
        title: 'chore(assistant): 0.1.1',
        url: 'https://github.com/dhaupin/appstruct/pull/130',
      },
    })
  })

  it('prefers the provider delivery id, so a redelivered event wakes once', () => {
    const first = prUpdateWake({ repo: 'a/b', number: 1, action: 'opened', delivery: 'd-1' })
    const again = prUpdateWake({ repo: 'a/b', number: 1, action: 'opened', delivery: 'd-1' })
    const other = prUpdateWake({ repo: 'a/b', number: 1, action: 'closed', delivery: 'd-2' })
    expect(first.id).toBe(again.id)
    expect(first.id).not.toBe(other.id)
  })

  it('refuses to build a wake without the id it would be deduped on', () => {
    expect(() => appWake({ app: 'store', id: '  ' })).toThrow(/app event id is required/)
    expect(() => prUpdateWake({ repo: 'a/b', number: '' })).toThrow(/pull request number is required/)
    expect(() => chatTurnWake({ conversation: 'chat-7', turn: '' })).toThrow(/turn id is required/)
    expect(() => scheduleWake({ job: 'nightly', at: '' })).toThrow(/schedule tick is required/)
  })

  it('dedupes the same event reported by two sources, and keeps the payload', async () => {
    const pr = { repo: 'dhaupin/appstruct', number: 130, action: 'merged', title: 'the cut' }
    const inbox = createInbox({
      sources: [() => prUpdateWake(pr), () => [prUpdateWake(pr), scheduleWake({ job: 'nightly', at: '2026-12-31T02:00:00Z' })]],
    })
    const drained = await inbox.drain()
    expect(drained.map((wake) => wake.id)).toEqual(['dhaupin/appstruct#130:merged', 'nightly@2026-12-31T02:00:00Z'])
    expect(drained[0].payload).toMatchObject({ title: 'the cut' })
    expect(await inbox.drain()).toEqual([])
  })
})
