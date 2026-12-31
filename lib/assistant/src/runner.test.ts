import { describe, expect, it } from 'vitest'

import { createMemoryBoard, type LogEntry, type Task, type TaskBoard } from './board.js'
import { loadGuide } from './guide.js'
import { createMemory, scratchpadKey } from './memory.js'
import { localOnlyPolicy } from './policy.js'
import { createRunner, dayOf, type ModelFn } from './runner.js'
import { createToolbelt, defineTool } from './toolbelt.js'
import { memoryTools } from './tools.js'

const GUIDE = loadGuide('buffy', {
  persona: 'Buffy. I run the other lanes and answer for what they did.',
  scope: 'dhaupin/appstruct. I may read any file and open a pull request.',
  style: 'Short messages. Lowercase is fine.',
  rules: '- Say what shipped, with the PR number.\n- Stop and ask when a decision is dhaupin\'s.',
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

describe('runner', () => {
  it('runs one turn end to end: a fake guide, a fake model, a real belt, a real board', async () => {
    const memory = createMemory()
    const belt = createToolbelt(memoryTools(memory))
    const board = createMemoryBoard([row()])

    const model: ModelFn = async (request) => {
      expect(request.guide).toContain('# buffy')
      expect(request.tools.map((tool) => tool.name)).toEqual(['memory.forget', 'memory.get', 'memory.search', 'memory.set'])
      return {
        text: 'opened the pull request, #128',
        toolCalls: [{ name: 'memory.set', args: { key: 'assist-pr', text: 'the frame landed in #128' } }],
      }
    }

    const runner = createRunner({ guide: GUIDE, model, toolbelt: belt, memory, board, today: TODAY })
    const result = await runner.next()

    expect(result).not.toBeNull()
    expect(result?.stopped).toBe('answer')
    expect(result?.task).toBe('T001-ASSIST-ABCDE')
    expect(result?.tools.map((tool) => tool.name)).toEqual(['memory.set'])

    // The turn's three side effects: the fact, the scratchpad, the row and log.
    expect(memory.get('assist-pr')?.text).toBe('the frame landed in #128')
    expect(memory.get(scratchpadKey('task:T001-ASSIST-ABCDE'))?.text).toBe('opened the pull request, #128')
    expect(board.read()[0]).toMatchObject({ status: 'in progress', owner: 'assistant' })
    expect(board.logs()[0]).toMatchObject({ date: '2026-12-31' })
    expect(board.logs()[0].entry.body).toBe('opened the pull request, #128')
  })

  it('stops on a question and parks the row as blocked', async () => {
    const board = createMemoryBoard([row()])
    const runner = createRunner({
      guide: GUIDE,
      model: () => ({ text: 'should I bump cache to 0.5.0?' }),
      toolbelt: createToolbelt(memoryTools(createMemory())),
      board,
      today: TODAY,
    })

    const result = await runner.next()
    expect(result?.stopped).toBe('question')
    expect(result?.question).toBe('should I bump cache to 0.5.0?')
    expect(board.read()[0].status).toBe('blocked')
    expect(board.logs()[0].entry.body).toContain('Stopped on a question.')
  })

  it('takes an explicit question field over the trailing question mark', async () => {
    const runner = createRunner({
      guide: GUIDE,
      model: () => ({ text: 'I could not finish.', question: 'which lane owns this?' }),
      toolbelt: createToolbelt([]),
    })
    const result = await runner.run({ thread: 't1', input: 'go' })
    expect(result.stopped).toBe('question')
    expect(result.question).toBe('which lane owns this?')
  })

  it('stops at the first tool that refuses, and says which one', async () => {
    const belt = createToolbelt(
      [
        ...memoryTools(createMemory()),
        defineTool({
          name: 'bridge.openhands.send',
          description: 'send',
          peer: 'bridgestruct',
          plan: () => ({ summary: 'send', steps: [] }),
          commit: () => 'sent',
        }),
      ],
      { policy: localOnlyPolicy() },
    )
    const runner = createRunner({
      guide: GUIDE,
      model: () => ({ text: 'done', toolCalls: [{ name: 'bridge.openhands.send', args: {} }] }),
      toolbelt: belt,
    })
    const result = await runner.run({ thread: 't1', input: 'send it' })
    expect(result.stopped).toBe('refused')
    expect(result.answer).toMatch(/needs bridgestruct/)
  })

  it('refuses a turn that asks for more tool calls than one turn may make', async () => {
    const runner = createRunner({
      guide: GUIDE,
      model: () => ({
        text: 'busy',
        toolCalls: Array.from({ length: 9 }, () => ({ name: 'memory.get', args: { key: 'k' } })),
      }),
      toolbelt: createToolbelt(memoryTools(createMemory())),
    })
    const result = await runner.run({ thread: 't1', input: 'go' })
    expect(result.stopped).toBe('refused')
    expect(result.answer).toMatch(/one turn may make 8/)
  })

  it('refuses to take a row another owner holds', async () => {
    const board = createMemoryBoard([row({ owner: 'someone-else', status: 'in progress' })])
    const runner = createRunner({
      guide: GUIDE,
      model: () => ({ text: 'should not run' }),
      toolbelt: createToolbelt([]),
      board,
      today: TODAY,
    })
    const result = await runner.run({ thread: 'task:T001-ASSIST-ABCDE', task: 'T001-ASSIST-ABCDE' })
    expect(result.stopped).toBe('refused')
    expect(result.answer).toMatch(/held by someone-else/)
    expect(board.read()[0].owner).toBe('someone-else')
  })

  it('refuses a task with no board attached, rather than pretending to claim it', async () => {
    const runner = createRunner({ guide: GUIDE, model: () => ({ text: 'x' }), toolbelt: createToolbelt([]) })
    const result = await runner.run({ thread: 't1', task: 'T001-ASSIST-ABCDE' })
    expect(result.stopped).toBe('refused')
    expect(result.answer).toMatch(/no board is attached/)
  })

  it('runs a turn with no task at all, from a wake', async () => {
    const runner = createRunner({
      guide: GUIDE,
      model: (request) => {
        expect(request.input).toBe('the chat finished')
        return { text: 'noted' }
      },
      toolbelt: createToolbelt([]),
    })
    const result = await runner.run({ thread: 'chat-1', wake: { id: 'c1', kind: 'chat', text: 'the chat finished' } })
    expect(result.stopped).toBe('answer')
    expect(result.task).toBeUndefined()
  })

  it('keeps the turn when the log cannot be written, and says why', async () => {
    const board: TaskBoard = {
      read: () => [row()],
      write: () => {},
      log: (_date: string, _entry: LogEntry) => {
        throw new Error('the disk is full')
      },
    }
    const runner = createRunner({
      guide: GUIDE,
      model: () => ({ text: 'all done' }),
      toolbelt: createToolbelt([]),
      board,
      today: TODAY,
    })
    const result = await runner.run({ thread: 't1' })
    expect(result.answer).toBe('all done')
    expect(result.logError).toBe('the disk is full')
  })

  it('returns null from next() when no row is claimable', async () => {
    const board = createMemoryBoard([row({ status: 'done' })])
    const runner = createRunner({ guide: GUIDE, model: () => ({ text: 'x' }), toolbelt: createToolbelt([]), board })
    expect(await runner.next()).toBeNull()
  })

  it('next() skips a row whose blocker is not done', async () => {
    const board = createMemoryBoard([
      row({ id: 'T001-ASSIST-ABCDE', status: 'todo' }),
      row({ id: 'T002-ASSIST-ABCDE', status: 'todo', blockedBy: ['T001-ASSIST-ABCDE'] }),
    ])
    const runner = createRunner({ guide: GUIDE, model: () => ({ text: 'x' }), toolbelt: createToolbelt([]), board })
    expect((await runner.next())?.task).toBe('T001-ASSIST-ABCDE')
    expect(await runner.next()).toBeNull()
  })

  it('next() needs a board', async () => {
    const runner = createRunner({ guide: GUIDE, model: () => ({ text: 'x' }), toolbelt: createToolbelt([]) })
    await expect(runner.next()).rejects.toThrow(/needs a board/)
  })

  it('a turn needs a thread', async () => {
    const runner = createRunner({ guide: GUIDE, model: () => ({ text: 'x' }), toolbelt: createToolbelt([]) })
    await expect(runner.run({ thread: ' ' })).rejects.toThrow(/needs a thread/)
  })
})

describe('the log day', () => {
  it('reads the day from a timestruct stamp, not from a UTC slice', () => {
    // 02:26Z on the 31st is 21:26 on the 30th in New York, and the log a person
    // writes there belongs to the 30th. The UTC slice of the same stamp says 31.
    const wall = '2026-12-31T02:26:16Z (America/New_York 21:26, EST)'
    expect(dayOf(wall)).toBe('2026-12-30')
    expect(wall.slice(0, 10)).toBe('2026-12-31')
  })

  it('refuses a wall value that is not a stamp', () => {
    expect(() => dayOf('yesterday')).toThrow(/two-half format/)
  })
})
