import { describe, expect, it } from 'vitest'
import { validateStore } from './validate.js'

const lane = (name: string, rows: string[]): string =>
  [`# ${name}`, '', '| id | title | status | owner | updated | links |', '| --- | --- | --- | --- | --- | --- |', ...rows, ''].join('\n')

const row = (id: string, status: string, links = '-'): string => `| ${id} | a task | ${status} | - | 2026-12-20 | ${links} |`

const codes = (files: { lane: string; text: string }[], options = {}) =>
  validateStore(files, { relations: true, ...options }).problems.map((problem) => problem.code)

describe('cancelled is a status, not a deletion', () => {
  it('parses, and keeps its key', () => {
    const report = validateStore([{ lane: 'CORE', text: lane('CORE', [row('T001-CORE-ABCDE', 'cancelled')]) }])
    expect(report.problems).toEqual([])
    expect(report.tasks[0].status).toBe('cancelled')
    expect(report.counts.CORE.cancelled).toBe(1)
  })

  it('is not counted as done, so abandonment and completion stay apart', () => {
    const report = validateStore([
      { lane: 'CORE', text: lane('CORE', [row('T001-CORE-ABCDE', 'cancelled'), row('T002-CORE-ABCDE', 'done')]) },
    ])
    expect(report.counts.CORE).toEqual({ cancelled: 1, done: 1 })
  })
})

describe('relations the store can walk', () => {
  it('reports two rows blocked by each other, once', () => {
    const report = validateStore(
      [
        {
          lane: 'CORE',
          text: lane('CORE', [
            row('T001-CORE-ABCDE', 'blocked', 'T002-CORE-ABCDE'),
            row('T002-CORE-ABCDE', 'blocked', 'T001-CORE-ABCDE'),
          ]),
        },
      ],
      { relations: true },
    )
    const cycles = report.problems.filter((problem) => problem.code === 'cycle')
    expect(cycles).toHaveLength(1)
    expect(cycles[0].message).toMatch(/blocked in a loop/)
  })

  it('reports a row blocked by itself', () => {
    const report = validateStore([{ lane: 'CORE', text: lane('CORE', [row('T001-CORE-ABCDE', 'blocked', 'T001-CORE-ABCDE')]) }], {
      relations: true,
    })
    expect(report.problems.map((problem) => problem.message)).toContain('T001-CORE-ABCDE is blocked by itself')
  })

  it('says nothing about a chain that ends', () => {
    expect(
      codes(
        [
          {
            lane: 'CORE',
            text: lane('CORE', [
              row('T001-CORE-ABCDE', 'blocked', 'T002-CORE-ABCDE'),
              row('T002-CORE-ABCDE', 'todo'),
            ]),
          },
        ],
        { relations: true },
      ),
    ).toEqual([])
  })

  it('does not walk a link into a lane this store does not have', () => {
    // A sibling's key cannot be walked, but it is a named blocker: no cycle, and
    // no `external-blocker` either, because the board can see what it waits on.
    expect(
      codes([{ lane: 'CORE', text: lane('CORE', [row('T001-CORE-ABCDE', 'blocked', 'vant:T009-PAY-11111')]) }], {
        relations: true,
      }),
    ).toEqual([])
  })

  it('warns once when blocked rows name nothing the board can list', () => {
    const report = validateStore(
      [
        {
          lane: 'CORE',
          text: lane('CORE', [
            row('T001-CORE-ABCDE', 'blocked', '#18'),
            row('T002-CORE-ABCDE', 'blocked'),
            row('T003-CORE-ABCDE', 'todo'),
          ]),
        },
      ],
      { relations: true },
    )
    const warnings = report.problems.filter((problem) => problem.code === 'external-blocker')
    expect(warnings).toHaveLength(1)
    expect(warnings[0].severity).toBe('warning')
    expect(warnings[0].message).toMatch(/2 blocked row/)
  })

  it('is off unless the reader asks, so a file stays a file', () => {
    const files = [
      {
        lane: 'CORE',
        text: lane('CORE', [row('T001-CORE-ABCDE', 'blocked', 'T002-CORE-ABCDE'), row('T002-CORE-ABCDE', 'blocked', 'T001-CORE-ABCDE')]),
      },
    ]
    expect(validateStore(files).problems).toEqual([])
    expect(codes(files)).toEqual(['cycle'])
  })
})

describe('a store declares what it reads', () => {
  it('warns once per family it holds and does not accept', () => {
    const files = [
      {
        lane: 'CORE',
        text: lane('CORE', [row('T001-CORE', 'todo'), row('T002-CORE', 'todo'), row('T003-CORE-ABCDE', 'todo')]),
      },
    ]
    const report = validateStore(files, { accepts: ['serial'], family: 'serial' })
    const warnings = report.problems.filter((problem) => problem.code === 'undeclared-family')
    expect(warnings).toHaveLength(1)
    expect(warnings[0].message).toMatch(/2 human key/)
    expect(warnings[0].message).toMatch(/2027-06-01/)
  })

  it('is silent once the history is declared', () => {
    const files = [{ lane: 'CORE', text: lane('CORE', [row('T001-CORE', 'todo'), row('T002-CORE-ABCDE', 'todo')]) }]
    // The nonce-less row still draws the separate `legacy-key` warning, which is
    // about the shape, not about who reads it.
    expect(validateStore(files, { accepts: ['serial', 'human'] }).problems.map((p) => p.code)).toEqual(['legacy-key'])
  })
})
