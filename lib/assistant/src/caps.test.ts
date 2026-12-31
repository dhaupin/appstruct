import { describe, expect, it } from 'vitest'

import { createMemoryBoard, type Task } from './board.js'
import { loadGuide } from './guide.js'
import { createMemory, scratchpadKey } from './memory.js'
import { createMemoryReceipts } from './receipts.js'
import { createRunner, type ModelFn, type ModelRequest } from './runner.js'
import { memoryTools } from './tools.js'
import { createToolbelt } from './toolbelt.js'

const guide = () =>
  loadGuide('buffy', {
    persona: 'Buffy. I run the other lanes and answer for what they did.',
    scope: 'dhaupin/appstruct. I may read any file and open a pull request.',
    style: 'Short messages. Lowercase is fine.',
    rules: '- Say what shipped, with the PR number.',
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
const SAME = 'the same answer every time, word for word, unchanged'

const build = (over: Partial<Parameters<typeof createRunner>[0]> = {}) => {
  const memory = createMemory()
  const receipts = createMemoryReceipts()
  const board = createMemoryBoard([row()])
  const runner = createRunner({
    guide: guide(),
    model: () => ({ text: 'done' }),
    toolbelt: createToolbelt(memoryTools(memory), { receipts }),
    memory,
    board,
    receipts,
    today: TODAY,
    ...over,
  })
  return { runner, memory, receipts, board }
}

describe('caps', () => {
  it('reports the turns used, the cap the provider exposed, and that it was capped', async () => {
    const { runner } = build({
      model: () => ({ text: 'a reply that ran into the cap', usage: { cap: 4096, finishReason: 'length' } }),
    })
    const result = await runner.run({ thread: 'main', task: 'T001-ASSIST-ABCDE' })
    expect(result.stopped).toBe('capped')
    expect(runner.status('main')).toMatchObject({ thread: 'main', turns: 1, capped: true, cap: 4096 })
  })

  it('reports a cap it was told about directly, and no cap when the provider says nothing', async () => {
    const told = build({ model: () => ({ text: 'capped', cap: 128, capped: true }) })
    await told.runner.run({ thread: 'main' })
    expect(told.runner.status('main')).toMatchObject({ capped: true, cap: 128 })

    const quiet = build({ model: () => ({ text: 'a normal answer' }) })
    await quiet.runner.run({ thread: 'main' })
    expect(quiet.runner.status('main')).toMatchObject({ capped: false })
    expect(quiet.runner.status('main').cap).toBeUndefined()
  })
})

describe('continuation', () => {
  it('is opt-in: with no maxContinues a continue is refused before the model is called', async () => {
    let calls = 0
    const { runner, receipts } = build({
      model: () => {
        calls += 1
        return { text: 'done' }
      },
    })
    const result = await runner.continue({ thread: 'main' })
    expect(result).toMatchObject({ stopped: 'refused', code: 'runner/continue-limit', continuation: true })
    expect(calls).toBe(0)
    expect(receipts.list({ kind: 'continuation' })).toHaveLength(0)
  })

  it('allows the number it was given, leaves a receipt for each, then stops and asks a person', async () => {
    let calls = 0
    const { runner, receipts } = build({
      maxContinues: 2,
      model: (request) => {
        calls += 1
        return { text: `turn ${request.depth} of the chain, which is long enough to count` }
      },
    })

    await runner.run({ thread: 'main' })
    const first = await runner.continue({ thread: 'main' })
    const second = await runner.continue({ thread: 'main' })
    expect(first).toMatchObject({ stopped: 'answer', continuation: true, depth: 2 })
    expect(second).toMatchObject({ stopped: 'answer', continuation: true, depth: 3 })

    const third = await runner.continue({ thread: 'main' })
    expect(third).toMatchObject({ stopped: 'capped', code: 'runner/continue-limit' })
    expect(third.question).toMatch(/has continued 2 time\(s\), and the limit is 2/)
    expect(calls).toBe(3)

    const receiptsForContinues = receipts.list({ kind: 'continuation' })
    expect(receiptsForContinues.map((receipt) => receipt.ok)).toEqual([true, true, false])
    expect(receiptsForContinues[2].code).toBe('runner/continue-limit')
    expect(runner.status('main')).toMatchObject({ continues: 2, depth: 3 })
  })

  it('stops on maxDepth even when the continuation count would allow more', async () => {
    const { runner } = build({
      maxContinues: 9,
      maxDepth: 2,
      model: (request) => ({ text: `depth ${request.depth}, and this answer is long enough` }),
    })
    await runner.run({ thread: 'main' })
    expect((await runner.continue({ thread: 'main' })).stopped).toBe('answer')
    const blocked = await runner.continue({ thread: 'main' })
    expect(blocked).toMatchObject({ stopped: 'capped', code: 'runner/depth-limit' })
    expect(blocked.question).toMatch(/is 2 turns deep, and the limit is 2/)
  })

  it('is a send with the flag: the model sees the continuation and its depth, and dry run still applies', async () => {
    const seen: ModelRequest[] = []
    const { runner, memory, board } = build({
      maxContinues: 3,
      model: (request) => {
        seen.push(request)
        return { text: 'an answer, long enough to be a real one' }
      },
    })
    await runner.run({ thread: 'main', input: 'go' })
    const planned = await runner.continue({ thread: 'main', input: 'and then' }, { dryRun: true })

    expect(seen[1].continuation).toBe(true)
    expect(seen[1].depth).toBe(2)
    expect(planned).toMatchObject({ dryRun: true, continuation: true })
    // The dry run wrote nothing: no pad line, no log entry, no claim.
    expect(memory.get(scratchpadKey('main'))?.text).toBe('an answer, long enough to be a real one')
    expect(board.logs()).toHaveLength(1)
    expect(board.read()[0].status).toBe('todo')
  })

  it('a fresh send resets the chain, so a person reply starts again', async () => {
    const { runner } = build({
      maxContinues: 1,
      model: () => ({ text: 'an answer, long enough to be a real one' }),
    })
    await runner.run({ thread: 'main' })
    await runner.continue({ thread: 'main' })
    expect((await runner.continue({ thread: 'main' })).stopped).toBe('capped')
    await runner.run({ thread: 'main' })
    expect(runner.status('main')).toMatchObject({ continues: 0, depth: 1 })
    expect((await runner.continue({ thread: 'main' })).stopped).toBe('answer')
  })
})

describe('the loop breaker', () => {
  const looping = () => ({
    maxContinues: 5,
    model: () => ({ text: SAME }),
  })

  it('warns first: it marks the lane and leaves a receipt, and keeps answering', async () => {
    const { runner, receipts } = build({ ...looping(), breaker: { mode: 'warn' } })
    await runner.run({ thread: 'main' })
    await runner.continue({ thread: 'main' })
    const third = await runner.continue({ thread: 'main' })

    expect(third.looping).toBe(true)
    expect(third.stopped).toBe('answer')
    expect(runner.status('main')).toMatchObject({ looping: true, stopped: false })
    const loop = receipts.list({ kind: 'loop' })
    expect(loop).toHaveLength(1)
    expect(loop[0]).toMatchObject({ ok: false, code: 'runner/looping' })
    expect(loop[0].reason).toMatch(/same-answer/)
    expect((await runner.continue({ thread: 'main' })).stopped).toBe('answer')
  })

  it('stops in stop mode and refuses continue until a person clears it', async () => {
    const { runner, receipts } = build({ ...looping(), breaker: { mode: 'stop' } })
    await runner.run({ thread: 'main' })
    await runner.continue({ thread: 'main' })
    await runner.continue({ thread: 'main' })

    expect(runner.status('main')).toMatchObject({ looping: true, stopped: true })
    const refused = await runner.continue({ thread: 'main' })
    expect(refused).toMatchObject({ stopped: 'looping', code: 'runner/looping' })

    runner.clearLoop('main', 'dhaupin')
    expect(runner.status('main')).toMatchObject({ looping: false, stopped: false })
    const cleared = receipts.list({ kind: 'loop' }).find((receipt) => receipt.what === 'clear')
    expect(cleared).toMatchObject({ ok: true, detail: { clearedBy: 'dhaupin' } })
    expect((await runner.continue({ thread: 'main' })).stopped).not.toBe('looping')
  })

  it('reads its thresholds from a pipestruct policy when one is present', async () => {
    const { runner } = build({
      maxContinues: 5,
      model: () => ({ text: SAME }),
      breaker: { mode: 'stop', policy: { loop: { repeats: 2 } } },
    })
    await runner.run({ thread: 'main' })
    await runner.continue({ thread: 'main' })
    expect(runner.status('main')).toMatchObject({ looping: true, stopped: true })
    expect(runner.status('main').breaker.thresholds.repeats).toBe(2)
  })
})

describe('a guide that moves', () => {
  it('refuses a turn when the guide changed after the runner was built', async () => {
    const live = guide()
    const { runner } = build({ guide: live })
    await runner.run({ thread: 'main' })
    live.persona = 'Someone else entirely, with different rules.'
    const result = await runner.run({ thread: 'main' })
    expect(result).toMatchObject({ stopped: 'refused', code: 'guide/changed' })
  })
})
