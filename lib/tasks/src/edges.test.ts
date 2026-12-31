import { describe, expect, it } from 'vitest'

import { claimTask, releaseTask } from './mutate.js'
import { nextTasks } from './next.js'
import { formatLane, parseLane, type Task } from './store.js'
import { validateStore } from './validate.js'

/**
 * The closing edges: the states a store reaches after a week of real use, and
 * the answers that were wrong when it did.
 *
 * Each one is a decision, not a bug report: a closed row is not claimable, an
 * unheld row is not a release, a header nobody recognises is an error naming
 * both shapes it accepts, an empty board is a board, a sibling repo's blocker is
 * a reference rather than a dangling key, and the JSON is a contract.
 */

const task = (over: Partial<Task> = {}): Task => ({
  id: 'T001-CORE-8Y0TP',
  lane: 'CORE',
  title: 'a task',
  status: 'todo',
  owner: '',
  updated: '2026-12-20',
  links: [],
  blockedBy: [],
  ...over,
})

describe('a closed row', () => {
  it('refuses a claim on a done row, and says how to reopen it', () => {
    const rows = [task({ status: 'done', owner: 'runner-1' })]
    expect(() => claimTask(rows, 'T001-CORE-8Y0TP', 'runner-2')).toThrow(/is done; reopen it with "set --status todo"/)
    expect(rows[0]).toMatchObject({ status: 'done', owner: 'runner-1' })
  })

  // `cancelled` is a tombstone, so a claim is the one write that would bring a
  // row back with no record of who decided to.
  it('refuses a claim on a cancelled row too', () => {
    const rows = [task({ status: 'cancelled' })]
    expect(() => claimTask(rows, 'T001-CORE-8Y0TP', 'runner-2')).toThrow(/is cancelled; reopen it with "set --status todo"/)
  })

  it('never offers a closed row in the first place', () => {
    const result = nextTasks([task({ status: 'done' }), task({ id: 'T002-CORE-8Y0TP', status: 'cancelled' })])
    expect(result).toEqual({ claimable: [], waiting: [] })
  })
})

describe('a release nobody needed', () => {
  it('reports that it released nothing, and leaves the row untouched', () => {
    const rows = [task({ status: 'in progress' })]
    const released = releaseTask(rows, 'T001-CORE-8Y0TP', { updated: '2026-12-31' })
    expect(released.released).toBe(false)
    expect(released.tasks).toBe(rows)
    expect(released.task).toMatchObject({ owner: '', status: 'in progress', updated: '2026-12-20' })
  })

  it('releases a row somebody holds, and clears the owner', () => {
    const released = releaseTask([task({ status: 'in progress', owner: 'runner-1' })], 'T001-CORE-8Y0TP', { updated: '2026-12-31' })
    expect(released.released).toBe(true)
    expect(released.task).toMatchObject({ owner: '', status: 'in progress', updated: '2026-12-31' })
  })
})

describe('a lane file with a header nobody wrote', () => {
  const stray = `# CORE

| id | title | status | owner | updated | links | notes |
| --- | --- | --- | --- | --- | --- | --- |
| T001-CORE-8Y0TP | a task | todo | - | 2026-12-20 | - | a note |
`

  it('is an error that names both shapes it accepts, not a crash', () => {
    const parsed = parseLane('CORE', stray)
    expect(parsed.problems.map((problem) => problem.code)).toEqual(['bad-header'])
    expect(parsed.problems[0].message).toMatch(/\| id \| title \| status \| owner \| updated \| links \|/)
    expect(parsed.problems[0].message).toMatch(/created/)
    expect(parsed.tasks).toEqual([])
  })

  it('still parses the lanes beside it, so one stray file does not hide a store', () => {
    const good = formatLane('PAY', [task({ id: 'T002-PAY-8Y0TP', lane: 'PAY' })])
    const report = validateStore([
      { lane: 'CORE', text: stray },
      { lane: 'PAY', text: good },
    ])
    expect(report.problems.filter((problem) => problem.code === 'bad-header')).toHaveLength(1)
    expect(report.tasks.map((row) => row.id)).toEqual(['T002-PAY-8Y0TP'])
  })
})

describe('an empty board', () => {
  it('offers nothing and waits on nothing, rather than failing', () => {
    expect(nextTasks([])).toEqual({ claimable: [], waiting: [] })
  })

  it('validates clean, because an empty store is a store', () => {
    expect(validateStore([]).problems).toEqual([])
  })

  it('reads a lane with a header and no rows', () => {
    const parsed = parseLane('CORE', formatLane('CORE', []))
    expect(parsed.problems).toEqual([])
    expect(parsed.tasks).toEqual([])
  })
})

describe('a row blocked by another repo', () => {
  const sibling = 'vant:T009-PAY-11111'

  it('waits on it and names it as written', () => {
    const result = nextTasks([task({ blockedBy: [sibling] })])
    expect(result.claimable).toEqual([])
    expect(result.waiting).toEqual([{ id: 'T001-CORE-8Y0TP', waitingOn: [sibling] }])
  })

  it('is a reference, not a dangling key, so the check does not grade it', () => {
    const text = formatLane('CORE', [task({ blockedBy: [sibling] })], 'v2')
    const report = validateStore([{ lane: 'CORE', text }])
    expect(report.problems.filter((problem) => problem.code.startsWith('dangling'))).toEqual([])
  })

  it('becomes claimable once the cell is empty, and only then', () => {
    const done = task({ blockedBy: [] })
    expect(nextTasks([done]).claimable.map((row) => row.id)).toEqual(['T001-CORE-8Y0TP'])
  })
})

/**
 * The JSON is what another program reads, so its keys are a contract: a rename
 * is a breaking change, and this is the test that makes it one on purpose.
 */
describe('the JSON another program reads', () => {
  // `JSON.stringify` keeps insertion order, so the order is part of what a
  // reader sees. A v1 row has no `created` and no `blockedBy`; a v2 row has both.
  it('a row is these keys, in this order', () => {
    const [row] = parseLane('CORE', formatLane('CORE', [task({ blockedBy: [] })], 'v2')).tasks
    expect(Object.keys(row)).toEqual(['id', 'lane', 'title', 'status', 'owner', 'updated', 'created', 'blockedBy', 'links'])
  })

  it('a v1 row carries neither of the v2 keys, so a reader can tell the shapes apart', () => {
    const [row] = parseLane('CORE', formatLane('CORE', [task()])).tasks
    expect(Object.keys(row)).toEqual(['id', 'lane', 'title', 'status', 'owner', 'updated', 'links'])
  })

  it('a queue is `claimable` and `waiting`, and a waiting row names what it waits on', () => {
    const result = nextTasks([task({ blockedBy: ['T002-CORE-8Y0TP'] })])
    expect(Object.keys(result)).toEqual(['claimable', 'waiting'])
    expect(Object.keys(result.waiting[0])).toEqual(['id', 'waitingOn'])
  })
})
