import { describe, expect, it } from 'vitest'

import { createMemoryBoard, type Task } from './board.js'
import { GuideError, loadGuide } from './guide.js'
import { createInbox } from './inbox.js'
import { createMemory } from './memory.js'
import { grantPolicy } from './policy.js'
import { createMemoryReceipts } from './receipts.js'
import { createRunner } from './runner.js'
import { memoryTools } from './tools.js'
import { createToolbelt, defineTool } from './toolbelt.js'

/**
 * The edges, one test each.
 *
 * These are the states a working assistant will meet in its first week: an empty
 * guide file, a guide that changed under a running frame, an inbox source that
 * throws, a tool that throws, a tool that hangs, a revoked grant, a claim on a
 * closed row, and a tool name the model invented. The rule for every one of them
 * is the same: **refuse clearly, or recover** - never a silent "allow", and never
 * a crash that loses the turn.
 */

const GUIDE = loadGuide('buffy', {
  persona: 'Buffy. I run the other lanes and answer for what they did.',
  scope: 'dhaupin/appstruct.',
  style: 'Short messages.',
  rules: '- Say what shipped.',
})

const row = (over: Partial<Task> = {}): Task => ({
  id: 'T001-ASSIST-ABCDE',
  lane: 'ASSIST',
  title: 'wire the assistant frame',
  status: 'todo',
  owner: '',
  updated: '2026-12-30',
  links: [],
  ...over,
})

const build = (over: Partial<Parameters<typeof createRunner>[0]> = {}) => {
  const memory = createMemory()
  const receipts = createMemoryReceipts()
  const board = createMemoryBoard([row()])
  const runner = createRunner({
    guide: GUIDE,
    model: () => ({ text: 'done' }),
    toolbelt: createToolbelt(memoryTools(memory), { receipts }),
    memory,
    board,
    receipts,
    today: () => '2026-12-31',
    ...over,
  })
  return { runner, memory, receipts, board }
}

describe('guide edges', () => {
  it('refuses an empty guide file, and names the file', () => {
    expect(() =>
      loadGuide('buffy', { persona: '  ', scope: 'x', style: 'y', rules: '- z' }),
    ).toThrow(GuideError)
    expect(() => loadGuide('buffy', { persona: '  ', scope: 'x', style: 'y', rules: '- z' })).toThrow(/missing persona\.md/)
  })

  it('refuses an invalid guide, and says what is wrong', () => {
    expect(() => loadGuide('buffy', { persona: 'p', scope: 's', style: 't', rules: 'not a bullet' })).toThrow(
      /rules is empty, so nothing says what it always does/,
    )
  })

  it('refuses a turn when the guide moved under the frame', async () => {
    const live = loadGuide('buffy', {
      persona: 'Buffy.',
      scope: 'dhaupin/appstruct.',
      style: 'Short.',
      rules: '- Say what shipped.',
    })
    const { runner } = build({ guide: live })
    live.scope = 'every repository in the org'
    expect(await runner.run({ thread: 'main' })).toMatchObject({ stopped: 'refused', code: 'guide/changed' })
  })
})

describe('inbox edges', () => {
  it('refuses a source that throws, and names which one', async () => {
    const inbox = createInbox({
      sources: [
        () => null,
        () => {
          throw new Error('the queue is unreachable')
        },
      ],
    })
    await expect(inbox.drain()).rejects.toThrow(/inbox source 1 failed: the queue is unreachable/)
  })

  it('refuses a wake with no id, instead of minting one and waking on every poll', async () => {
    const inbox = createInbox({ sources: [() => ({ kind: 'app', id: '  ' })] })
    await expect(inbox.drain()).rejects.toThrow(/no id/)
  })
})

describe('tool edges', () => {
  it('turns a tool that throws into a refused turn that still writes the row log', async () => {
    const { runner, board } = build({
      toolbelt: createToolbelt([
        defineTool({
          name: 'fs.write',
          description: 'Write a file',
          plan: () => ({ summary: 'write', steps: ['write it'] }),
          commit: () => {
            throw new Error('EACCES: permission denied')
          },
        }),
      ]),
      model: () => ({ text: 'writing the file now', toolCalls: [{ name: 'fs.write', args: { path: '/etc/hosts' } }] }),
    })
    const result = await runner.run({ thread: 'main', task: 'T001-ASSIST-ABCDE' })
    expect(result).toMatchObject({ stopped: 'refused', code: 'tool/failed' })
    expect(result.answer).toMatch(/fs\.write: the tool failed: EACCES/)
    expect(board.logs()).toHaveLength(1)
  })

  it('stops a tool that hangs, rather than holding the turn open', async () => {
    const { runner } = build({
      toolbelt: createToolbelt(
        [
          defineTool({
            name: 'http.post',
            description: 'Post something',
            timeoutMs: 5,
            plan: () => ({ summary: 'post', steps: ['post it'] }),
            commit: () => new Promise((resolve) => setTimeout(() => resolve('late'), 100)),
          }),
        ],
        {},
      ),
      model: () => ({ text: 'posting it now', toolCalls: [{ name: 'http.post', args: {} }] }),
    })
    const result = await runner.run({ thread: 'main' })
    expect(result).toMatchObject({ stopped: 'refused', code: 'tool/timeout' })
  })

  it('refuses a tool name the model invented, and names what the belt has', async () => {
    const { runner } = build({
      model: () => ({ text: 'let me write that file', toolCalls: [{ name: 'fs.write', args: {} }] }),
    })
    const result = await runner.run({ thread: 'main' })
    expect(result).toMatchObject({ stopped: 'refused', code: 'tool/unknown' })
    expect(result.answer).toMatch(/this belt has memory\.forget, memory\.get, memory\.search, memory\.set/)
  })

  it('refuses a reply that asks for more tool calls than one turn may make', async () => {
    const { runner } = build({
      maxTools: 1,
      model: () => ({
        text: 'several writes',
        toolCalls: [
          { name: 'memory.set', args: { key: 'a', text: 'one' } },
          { name: 'memory.set', args: { key: 'b', text: 'two' } },
        ],
      }),
    })
    expect(await runner.run({ thread: 'main' })).toMatchObject({ stopped: 'refused', code: 'tool/too-many' })
  })
})

describe('grant and claim edges', () => {
  it('refuses an outward action with no grant, in the frame own words', async () => {
    const sent: string[] = []
    const belt = createToolbelt(
      [
        {
          name: 'bridge.send',
          description: 'Send a message',
          peer: 'bridgestruct',
          outward: 'send',
          plan: () => ({ summary: 'send', steps: ['call the provider'] }),
          commit: () => {
            sent.push('sent')
            return { ok: true }
          },
        },
      ],
      { policy: grantPolicy(undefined) },
    )
    const { runner } = build({
      toolbelt: belt,
      model: () => ({ text: 'sending it', toolCalls: [{ name: 'bridge.send', args: {} }] }),
    })
    expect(await runner.run({ thread: 'main' })).toMatchObject({ stopped: 'refused', code: 'grant/missing' })
    expect(sent).toEqual([])
  })

  it('refuses a claim on a row that is already done, and recovers on the next turn', async () => {
    const closed = createMemoryBoard([row({ status: 'done' })])
    const { runner, receipts } = build({ board: closed })
    const refused = await runner.run({ thread: 'task:T001-ASSIST-ABCDE', task: 'T001-ASSIST-ABCDE' })
    expect(refused).toMatchObject({ stopped: 'refused', code: 'board/claim-refused' })
    expect(receipts.list({ kind: 'claim' })[0].ok).toBe(false)

    // The frame is not poisoned by it: another thread still runs a turn.
    const recovered = await runner.run({ thread: 'main' })
    expect(recovered).toMatchObject({ stopped: 'answer' })
    expect(closed.read()[0].status).toBe('done')
  })

  it('refuses a task key with no board attached, instead of pretending to claim it', async () => {
    const { runner } = build({ board: undefined })
    expect(await runner.run({ thread: 'main', task: 'T001-ASSIST-ABCDE' })).toMatchObject({
      stopped: 'refused',
      code: 'board/no-board',
    })
  })
})
