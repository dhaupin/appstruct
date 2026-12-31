import { describe, expect, it } from 'vitest'

import { createMemoryBoard, type Task } from './board.js'
import { loadGuide } from './guide.js'
import { createMemory, createScratchpad, scratchpadKey } from './memory.js'
import { createMemoryReceipts } from './receipts.js'
import { createRunner, type ModelFn } from './runner.js'
import { memoryTools } from './tools.js'
import { createToolbelt } from './toolbelt.js'

const GUIDE = () =>
  loadGuide('buffy', {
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

const TODAY = () => '2026-12-31'

const worker = (board: ReturnType<typeof createMemoryBoard>, owner: string, model: ModelFn = () => ({ text: 'done, and it is long enough to count' })) => {
  const memory = createMemory()
  return createRunner({
    guide: GUIDE(),
    model,
    toolbelt: createToolbelt(memoryTools(memory)),
    memory,
    board,
    owner,
    today: TODAY,
  })
}

describe('claiming work', () => {
  it('one claim per task: the second worker finds nothing to claim', async () => {
    const board = createMemoryBoard([row()])
    const first = await worker(board, 'worker-a').next()
    const second = await worker(board, 'worker-b').next()

    expect(first?.task).toBe('T001-ASSIST-ABCDE')
    expect(second).toBeNull()
    expect(board.read()[0]).toMatchObject({ owner: 'worker-a', status: 'in progress' })
  })

  it('refuses a claim on a task that is already done, naming the row and the store reason', async () => {
    const board = createMemoryBoard([row({ status: 'done' })])
    const receipts = createMemoryReceipts()
    const runner = createRunner({
      guide: GUIDE(),
      model: () => ({ text: 'should never be asked' }),
      toolbelt: createToolbelt(memoryTools(createMemory())),
      board,
      receipts,
      today: TODAY,
    })
    const result = await runner.run({ thread: 'task:T001-ASSIST-ABCDE', task: 'T001-ASSIST-ABCDE' })
    expect(result).toMatchObject({ stopped: 'refused', code: 'board/claim-refused', task: 'T001-ASSIST-ABCDE' })
    expect(result.answer).toMatch(/T001-ASSIST-ABCDE is done; reopen it/)
    expect(receipts.list({ kind: 'claim', ok: false })[0]).toMatchObject({ code: 'board/claim-refused', task: 'T001-ASSIST-ABCDE' })
  })

  it('a dry run claims nothing, so a rehearsal cannot take the row', async () => {
    const board = createMemoryBoard([row()])
    const runner = worker(board, 'worker-a')
    const result = await runner.send({ thread: 'main', task: 'T001-ASSIST-ABCDE' }, { dryRun: true })
    expect(result).toMatchObject({ dryRun: true, task: 'T001-ASSIST-ABCDE' })
    expect(board.read()[0]).toMatchObject({ owner: '', status: 'todo' })
  })
})

describe('memory and the scratchpad page', () => {
  it('forget removes a note completely: the store, the search and the snapshot', async () => {
    const memory = createMemory()
    const belt = createToolbelt(memoryTools(memory))
    memory.set('deploy-key', 'the staging key lives in escrow', { tags: ['ops'] })
    expect(memory.search('staging')).toHaveLength(1)

    const result = await belt.call('memory.forget', { key: 'deploy-key' })
    expect(result).toMatchObject({ ok: true })
    expect(result.output).toEqual({ key: 'deploy-key', removed: true })
    expect(memory.get('deploy-key')).toBeUndefined()
    expect(memory.search('staging')).toHaveLength(0)
    expect(memory.snapshot().entries).toHaveLength(0)
  })

  it('the pad is durable across turns and reads as a small page, not a chat log', async () => {
    const memory = createMemory()
    const board = createMemoryBoard([row()])
    let turn = 0
    const runner = createRunner({
      guide: GUIDE(),
      model: () => {
        turn += 1
        return { text: `turn ${turn}: the frame is wired, and the tests pass` }
      },
      toolbelt: createToolbelt(memoryTools(memory)),
      memory,
      board,
      today: TODAY,
    })

    await runner.run({ thread: 'main' })
    await runner.run({ thread: 'main' })
    const pad = createScratchpad(memory, 'main')
    expect(pad.read().split('\n')).toHaveLength(2)
    expect(pad.page()).toBe('# main\n\nturn 1: the frame is wired, and the tests pass\nturn 2: the frame is wired, and the tests pass')
  })

  it('the pad is bounded: the oldest lines go first, and what is left fits', () => {
    const memory = createMemory()
    const pad = createScratchpad(memory, 'main', { maxChars: 200 })
    for (let index = 0; index < 40; index += 1) pad.append(`line ${index} of a pad that must stay small`)
    const kept = pad.read()
    expect(kept.length).toBeLessThanOrEqual(200)
    expect(kept).toContain('line 39')
    expect(kept).not.toContain('line 0 ')
  })

  it('a thread cannot read another thread notes', () => {
    const memory = createMemory()
    createScratchpad(memory, 'main').append('the main thread decided X')
    expect(createScratchpad(memory, 'other').read()).toBe('')
    expect(memory.get(scratchpadKey('main'))?.text).toBe('the main thread decided X')
  })
})

describe('speaking for someone', () => {
  it('an outward tool with a revoked grant stops the turn before the provider is reached', async () => {
    const sent: string[] = []
    const board = createMemoryBoard([row()])
    const belt = createToolbelt(
      [
        {
          name: 'bridge.send',
          description: 'Send a message',
          peer: 'bridgestruct',
          outward: 'send',
          plan: () => ({ summary: 'send one message', steps: ['call the provider'] }),
          commit: () => {
            sent.push('sent')
            return { ok: true }
          },
        },
      ],
      { policy: { check: () => ({ ok: false, code: 'grant/revoked', reason: 'the grant for this outward action is revoked: withdrawn' }) } },
    )
    const runner = createRunner({
      guide: GUIDE(),
      model: () => ({ text: 'I will send it now.', toolCalls: [{ name: 'bridge.send', args: {} }] }),
      toolbelt: belt,
      board,
      today: TODAY,
    })

    const result = await runner.run({ thread: 'main' })
    expect(result).toMatchObject({ stopped: 'refused', code: 'grant/revoked' })
    expect(result.answer).toMatch(/the grant for this outward action is revoked/)
    expect(sent).toEqual([])
    expect(board.logs()).toHaveLength(1)
  })
})
