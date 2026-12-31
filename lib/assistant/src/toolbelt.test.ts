import { describe, expect, it } from 'vitest'

import { grantPolicy, type Grant } from './policy.js'
import { createMemoryReceipts } from './receipts.js'
import { createToolbelt, defineTool, type Tool } from './toolbelt.js'

const noteTool = (log: { plans: number; commits: number; texts: string[] }): Tool => ({
  name: 'note.write',
  description: 'Write a note',
  where: (args) => `note:${String(args.key ?? '')}`,
  plan: (args) => {
    log.plans += 1
    return { summary: `write ${String(args.text ?? '')}`, steps: [`write note ${String(args.key ?? '')}`] }
  },
  commit: (args) => {
    log.commits += 1
    log.texts.push(String(args.text ?? ''))
    return { key: String(args.key ?? ''), wrote: true }
  },
})

const fresh = () => ({ plans: 0, commits: 0, texts: [] as string[] })

describe('toolbelt', () => {
  it('a plan writes nothing and a commit writes once, and both leave a receipt', async () => {
    const log = fresh()
    const receipts = createMemoryReceipts()
    const belt = createToolbelt([noteTool(log)], { receipts })

    const planned = await belt.plan('note.write', { key: 'a', text: 'one' })
    expect(planned).toMatchObject({ ok: true, dryRun: true })
    expect(planned.plan?.steps).toEqual(['write note a'])
    expect(log.commits).toBe(0)

    const committed = await belt.call('note.write', { key: 'a', text: 'one' })
    expect(committed).toMatchObject({ ok: true, dryRun: false })
    expect(log.commits).toBe(1)

    const [planReceipt, commitReceipt] = receipts.list()
    expect(planReceipt).toMatchObject({ kind: 'tool', what: 'note.write', where: 'note:a', ok: true })
    expect(planReceipt.detail).toMatchObject({ dryRun: true })
    expect(commitReceipt).toMatchObject({ kind: 'tool', where: 'note:a', ok: true })
    expect(commitReceipt.ms).toBeGreaterThanOrEqual(0)
  })

  it('a dry run through call() plans and does not commit', async () => {
    const log = fresh()
    const belt = createToolbelt([noteTool(log)])
    const result = await belt.call('note.write', { key: 'a', text: 'one' }, { dryRun: true })
    expect(result).toMatchObject({ ok: true, dryRun: true })
    expect(log.commits).toBe(0)
  })

  it('turns a tool that throws into a refusal with a code and a receipt', async () => {
    const receipts = createMemoryReceipts()
    const belt = createToolbelt(
      [
        defineTool({
          name: 'fs.write',
          description: 'Write a file',
          plan: () => ({ summary: 'write', steps: ['write the file'] }),
          commit: () => {
            throw new Error('EACCES: permission denied')
          },
        }),
      ],
      { receipts },
    )
    const result = await belt.call('fs.write', {})
    expect(result).toMatchObject({ ok: false, code: 'tool/failed' })
    expect(result.reason).toMatch(/EACCES/)
    expect(receipts.list({ ok: false })[0]).toMatchObject({ what: 'fs.write', code: 'tool/failed' })
  })

  it('stops a tool that does not finish, and names the timeout', async () => {
    const belt = createToolbelt(
      [
        defineTool({
          name: 'http.post',
          description: 'Post something',
          timeoutMs: 10,
          plan: () => ({ summary: 'post', steps: ['post it'] }),
          commit: () => new Promise((resolve) => setTimeout(() => resolve('late'), 200)),
        }),
      ],
    )
    const result = await belt.call('http.post', {})
    expect(result).toMatchObject({ ok: false, code: 'tool/timeout' })
    expect(result.reason).toMatch(/did not finish within 10ms/)
  })

  it('runs a commit once per idempotency key, and replays the first output', async () => {
    const log = fresh()
    const belt = createToolbelt([noteTool(log)], {
      idempotencyKey: (name, args) => `${name}:${String(args.key ?? '')}`,
    })
    const first = await belt.call('note.write', { key: 'a', text: 'one' })
    const second = await belt.call('note.write', { key: 'a', text: 'one' })
    expect(log.commits).toBe(1)
    expect(second).toMatchObject({ ok: true, replayed: true })
    expect(second.output).toEqual(first.output)
  })

  it('refuses an unknown tool name instead of throwing, and names what the belt has', async () => {
    const receipts = createMemoryReceipts()
    const belt = createToolbelt([noteTool(fresh())], { receipts })
    const result = await belt.call('fs.write', {})
    expect(result).toMatchObject({ ok: false, code: 'tool/unknown' })
    expect(result.reason).toMatch(/this belt has note\.write/)
    expect(receipts.list({ ok: false })).toHaveLength(1)
  })

  it('asks the policy before the plan, so a refused tool is never even described', async () => {
    const log = fresh()
    const belt = createToolbelt([noteTool(log)], {
      policy: {
        check: () => ({ ok: false, code: 'traveller/not-permitted', reason: 'the traveller does not permit this tool' }),
      },
    })
    const result = await belt.call('note.write', { key: 'a', text: 'one' })
    expect(result).toMatchObject({ ok: false, code: 'traveller/not-permitted' })
    expect(log.plans).toBe(0)
    expect(log.commits).toBe(0)
  })
})

describe('the outward grant', () => {
  const sendTool = (sent: string[]): Tool => ({
    name: 'bridge.send',
    description: 'Send a message',
    peer: 'bridgestruct',
    outward: 'send',
    object: 'thread:main',
    plan: () => ({ summary: 'send one message', steps: ['call the provider'] }),
    commit: () => {
      sent.push('sent')
      return { ok: true }
    },
  })

  const grant = (over: Partial<Grant> = {}): Grant => ({ kinds: ['send', 'pr', 'comment', 'task'], ...over })

  it('lets a covered action reach the provider', async () => {
    const sent: string[] = []
    const belt = createToolbelt([sendTool(sent)], { policy: grantPolicy(grant()) })
    const result = await belt.call('bridge.send', {})
    expect(result.ok).toBe(true)
    expect(sent).toEqual(['sent'])
  })

  it('refuses with no grant at all, and the provider is never reached', async () => {
    const sent: string[] = []
    const belt = createToolbelt([sendTool(sent)], { policy: grantPolicy(undefined) })
    const result = await belt.call('bridge.send', {})
    expect(result).toMatchObject({ ok: false, code: 'grant/missing' })
    expect(sent).toEqual([])
  })

  it('refuses a revoked grant in the frame own words, and the provider is never reached', async () => {
    const sent: string[] = []
    const belt = createToolbelt([sendTool(sent)], {
      policy: grantPolicy(grant({ revoked: true, note: 'the person withdrew it' })),
    })
    const result = await belt.call('bridge.send', {})
    expect(result).toMatchObject({ ok: false, code: 'grant/revoked' })
    expect(result.reason).toMatch(/revoked \(the person withdrew it\)/)
    expect(sent).toEqual([])
  })

  it('refuses an outward kind the grant does not cover', async () => {
    const sent: string[] = []
    const belt = createToolbelt([sendTool(sent)], { policy: grantPolicy(grant({ kinds: ['pr'] })) })
    expect(await belt.call('bridge.send', {})).toMatchObject({ ok: false, code: 'grant/refused' })
    expect(sent).toEqual([])
  })

  it('refuses an object the grant does not name', async () => {
    const sent: string[] = []
    const belt = createToolbelt([sendTool(sent)], { policy: grantPolicy(grant({ objects: ['thread:other'] })) })
    expect(await belt.call('bridge.send', {})).toMatchObject({ ok: false, code: 'grant/refused' })
    expect(sent).toEqual([])
  })
})
