import { describe, expect, it, vi } from 'vitest'

/**
 * The registry copy of `@creadev.org/tasks` is 0.4.0 and has no `nextTasks`.
 *
 * `runner.ts` reads it off the namespace for exactly this case, so the frame
 * loads and `next()` refuses by name instead of the import failing at link time
 * and taking the whole package down. This file is that copy: the real module with
 * `nextTasks` removed, nothing else.
 */
vi.mock('@creadev.org/tasks', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  const { nextTasks: _omitted, ...served } = actual
  return served
})

const { createMemoryBoard } = await import('./board.js')
const { loadGuide } = await import('./guide.js')
const { createMemory } = await import('./memory.js')
const { createRunner } = await import('./runner.js')
const { memoryTools } = await import('./tools.js')
const { createToolbelt } = await import('./toolbelt.js')

const GUIDE = loadGuide('buffy', {
  persona: 'Buffy. I run the other lanes and answer for what they did.',
  scope: 'dhaupin/appstruct.',
  style: 'Short messages.',
  rules: '- Say what shipped.',
})

const runner = () =>
  createRunner({
    guide: GUIDE,
    model: () => ({ text: 'done' }),
    toolbelt: createToolbelt(memoryTools(createMemory())),
    board: createMemoryBoard([
      { id: 'T007-ASSIST-QR2XZ', lane: 'ASSIST', title: 'wire the frame', status: 'todo', owner: '', updated: '2026-12-30', links: [] },
    ]),
    today: () => '2026-12-31',
  })

describe('a task store without nextTasks', () => {
  it('still loads, and next() refuses by name with a row a caller can pass instead', async () => {
    await expect(runner().next()).rejects.toThrow(/does not export nextTasks/)
    await expect(runner().next()).rejects.toThrow(/run\(\{ thread, task: "T007-ASSIST-QR2XZ" \}\)/)
  })

  it('runs a turn on a task key it was given, so the rest of the frame is unaffected', async () => {
    const result = await runner().run({ thread: 'task:T007-ASSIST-QR2XZ', task: 'T007-ASSIST-QR2XZ' })
    expect(result).toMatchObject({ stopped: 'answer', task: 'T007-ASSIST-QR2XZ' })
  })
})
