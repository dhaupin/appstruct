import { describe, expect, it } from 'vitest'
import { detectShape, formatLane, parseLane, toV2, type Task } from './store.js'
import { validateStore } from './validate.js'

const task = (patch: Partial<Task> = {}): Task => ({
  id: 'T001-CORE-ABCDE',
  lane: 'CORE',
  title: 'a task',
  status: 'todo',
  owner: '',
  updated: '2026-12-20',
  links: [],
  ...patch,
})

describe('the v2 columns', () => {
  it('round-trips created and blocked_by', () => {
    const tasks = [
      task({ created: '2026-12-01', updated: '2026-12-20', links: ['#18'], blockedBy: ['T002-CORE-ABCDE'] }),
      task({ id: 'T002-CORE-ABCDE', title: 'the blocker' }),
    ]
    const text = formatLane('CORE', tasks, 'v2')
    expect(text).toContain('| id | title | status | owner | created | updated | links | blocked_by |')
    const parsed = parseLane('CORE', text)
    expect(parsed.problems).toEqual([])
    expect(parsed.shape).toBe('v2')
    const first = parsed.tasks.find((entry) => entry.id === 'T001-CORE-ABCDE')!
    expect(first.created).toBe('2026-12-01')
    expect(first.blockedBy).toEqual(['T002-CORE-ABCDE'])
    expect(first.links).toEqual(['#18'])
  })

  it('reads a v1 file as v1, and keeps created undefined rather than invented', () => {
    const parsed = parseLane('CORE', formatLane('CORE', [task()]))
    expect(parsed.shape).toBe('v1')
    expect(parsed.tasks[0].created).toBeUndefined()
    expect(parsed.tasks[0].blockedBy).toBeUndefined()
  })

  it('refuses a row whose cell count matches neither shape', () => {
    const text = formatLane('CORE', [task()], 'v2').replace('| a task |', '| a task | extra |')
    const codes = parseLane('CORE', text).problems.map((problem) => problem.code)
    expect(codes).toContain('bad-row')
  })

  it('refuses a creation date after the update, and a blocker that is not a key', () => {
    const text = formatLane(
      'CORE',
      [task({ created: '2026-12-21', updated: '2026-12-20', blockedBy: ['#18'] })],
      'v2',
    )
    const problems = parseLane('CORE', text).problems
    expect(problems.map((problem) => problem.code)).toContain('bad-date')
    expect(problems.map((problem) => problem.code)).toContain('bad-blocked-by')
  })

  it('detects the shape from the header alone', () => {
    expect(detectShape(formatLane('CORE', [], 'v1'))).toBe('v1')
    expect(detectShape(formatLane('CORE', [], 'v2'))).toBe('v2')
    expect(detectShape('# CORE\n')).toBe('v1')
  })
})

describe('upgrade --to v2', () => {
  it('rewrites a v1 lane and says what it could not know', () => {
    const v1 = formatLane('CORE', [task({ updated: '2026-12-20' }), task({ id: 'T002-CORE-ABCDE' })])
    const result = toV2('CORE', v1)
    expect(detectShape(result.text)).toBe('v2')
    expect(result.rows).toBe(2)
    expect(result.missingCreated).toBe(2)
    // The column is empty, not copied from `updated`: a first-seen date is not a
    // last-touched one, and a record that guesses is worse than one that says so.
    expect(result.text).toContain('| T001-CORE-ABCDE | a task | todo | - | - | 2026-12-20 |')
  })

  it('leaves a v2 lane alone, and counts only the rows still missing a date', () => {
    const v2 = formatLane('CORE', [task({ created: '2026-12-01' }), task({ id: 'T002-CORE-ABCDE' })], 'v2')
    const result = toV2('CORE', v2)
    expect(result.text).toBe(v2)
    expect(result.missingCreated).toBe(1)
  })

  it('refuses a file a rewrite cannot repair', () => {
    const broken = formatLane('CORE', [task()]).replace('| todo |', '| doing |')
    expect(() => toV2('CORE', broken)).toThrow(/cannot repair/)
  })
})

describe('a store mid-migration', () => {
  it('warns once about two shapes, and still reads both', () => {
    const files = [
      { lane: 'CORE', text: formatLane('CORE', [task()]) },
      { lane: 'OPS', text: formatLane('OPS', [task({ id: 'T002-OPS-ABCDE', lane: 'OPS' })], 'v2') },
    ]
    const report = validateStore(files)
    expect(report.tasks).toHaveLength(2)
    const warnings = report.problems.filter((problem) => problem.code === 'mixed-shape')
    expect(warnings).toHaveLength(1)
    expect(warnings[0].message).toMatch(/1 v1, 1 v2/)
  })

  it('walks blocked_by as a relation', () => {
    const files = [
      {
        lane: 'CORE',
        text: formatLane(
          'CORE',
          [
            task({ status: 'blocked', blockedBy: ['T002-CORE-ABCDE'] }),
            task({ id: 'T002-CORE-ABCDE', status: 'blocked', blockedBy: ['T001-CORE-ABCDE'] }),
          ],
          'v2',
        ),
      },
    ]
    const codes = validateStore(files, { relations: true }).problems.map((problem) => problem.code)
    expect(codes).toContain('cycle')
  })
})
