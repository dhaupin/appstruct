/**
 * The probe corpus.
 *
 * One case per hostile input this package has been asked to survive, and the
 * verdict it must get. The unit suites assert behaviour; this file asserts
 * verdicts, so a pass that finds something new appends a case here and the next
 * pass starts from the list instead of from a blank page.
 *
 * Run with `npm run probes`. Every case names what it is trying to break, so a
 * failure reads as a sentence.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { isError, parseLane } from '../src/store.js'
import { addTask, appendLog, claimTask, updateTask } from '../src/mutate.js'
import { readStore } from '../src/read.js'
import { validateStore } from '../src/validate.js'
import { parseReserved, reserve } from '../src/reserved.js'
import { slotFor } from '../src/key.js'
import { migrateLegacy } from '../src/migrate.js'
import { main } from '../src/cli.js'

const lane = (rows: string[], name = 'CORE'): string =>
  [`# ${name}`, '', '| id | title | status | owner | updated | links |', '| --- | --- | --- | --- | --- | --- |', ...rows, ''].join('\n')

const dirs: string[] = []
const scratch = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'tasks-probe-'))
  dirs.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const codesOf = (text: string, name = 'CORE'): string[] => parseLane(name, text).problems.map((problem) => problem.code)

describe('a date the calendar does not have', () => {
  it('a row updated on 30 February', () => {
    expect(codesOf(lane(['| T001-CORE-8Y0TP | one | todo | - | 2026-02-30 | - |']))).toContain('bad-date')
  })

  it('a row updated in month 13', () => {
    expect(codesOf(lane(['| T001-CORE-8Y0TP | one | todo | - | 2026-13-45 | - |']))).toContain('bad-date')
  })

  it('a log file named for a day that never happened', () => {
    const dir = scratch()
    writeFileSync(join(dir, 'CORE.md'), lane(['| T001-CORE-8Y0TP | one | todo | - | - | - |']))
    mkdirSync(join(dir, 'log'))
    writeFileSync(join(dir, 'log', '2026-02-30.md'), '# 2026-02-30\n')
    expect(readStore({ dir }).problems.map((problem) => problem.code)).toContain('bad-log-name')
  })

  it('add, log and migrate refuse to write one', () => {
    expect(() => addTask([], { lane: 'CORE', title: 'x', updated: '2026-02-30', existing: [] })).toThrow(/not a real/)
    expect(() => appendLog(null, '2026-02-30', { body: 'prose' })).toThrow(/not a real/)
    expect(() => migrateLegacy('# x', '2026-02-30')).toThrow(/must be a real/)
  })

  it('a migration section dated with one is filed under the run date', () => {
    const migration = migrateLegacy('## 2026-02-30\n\nprose\n', '2026-12-20')
    expect(migration.logs.map((log) => log.date)).toEqual(['2026-12-20'])
  })
})

describe('a cell that renders as something other than it holds', () => {
  it('an ANSI escape in a title', () => {
    expect(codesOf(lane(['| T001-CORE-8Y0TP | \u001b[31mred | todo | - | - | - |']))).toContain('control-char')
  })

  it('a right-to-left override in a title', () => {
    expect(codesOf(lane(['| T001-CORE-8Y0TP | \u202egnp.exe | todo | - | - | - |']))).toContain('control-char')
  })

  it('an Arabic letter mark in a title', () => {
    expect(codesOf(lane(['| T001-CORE-8Y0TP | a\u061cb | todo | - | - | - |']))).toContain('control-char')
  })

  it('a line separator in a title', () => {
    expect(codesOf(lane(['| T001-CORE-8Y0TP | a\u2028b | todo | - | - | - |']))).toContain('control-char')
  })

  it('a pipe, which the table has no escape for', () => {
    expect(() => addTask([], { lane: 'CORE', title: 'a|b', existing: [] })).toThrow(/cannot contain/)
  })

  it('a newline in a title', () => {
    expect(() => addTask([], { lane: 'CORE', title: 'a\nb', existing: [] })).toThrow(/one line/)
  })

  it('a status the format does not have', () => {
    const { task } = addTask([], { lane: 'CORE', title: 'one', existing: [] })
    expect(() => updateTask([task], task.id, { status: 'done!' as never })).toThrow()
  })

  it('an owner of "-", which reads back as nobody', () => {
    const { tasks, task } = addTask([], { lane: 'CORE', title: 'one', existing: [] })
    expect(() => claimTask(tasks, task.id, '-')).toThrow(/cannot be "-"/)
  })
})

describe('an edge that does not land', () => {
  it('a row blocking on a key no lane file lists', () => {
    const report = validateStore([{ lane: 'CORE', text: lane(['| T001-CORE-8Y0TP | one | blocked | - | - | T999-CORE-AAAAA |']) }])
    const dangling = report.problems.filter((problem) => problem.code === 'dangling-link')
    expect(dangling).toHaveLength(1)
    expect(dangling[0] && isError(dangling[0])).toBe(false)
  })

  it('a sibling repo key is a reference, not a claim', () => {
    const report = validateStore([{ lane: 'CORE', text: lane(['| T001-CORE-8Y0TP | one | blocked | - | - | vant:T009-PAY-11111 |']) }])
    expect(report.problems.map((problem) => problem.code)).not.toContain('dangling-link')
  })
})

describe('an allocation that cannot be true', () => {
  it('a slot from an invalid clock', () => {
    expect(() => slotFor(new Date('nope'))).toThrow(/needs a real instant/)
  })

  it('an epoch of 30 February', () => {
    expect(() => slotFor(new Date('2026-06-01T00:00:00Z'), '2026-02-30')).toThrow(/not a real date/)
  })

  it('the same key reserved twice', () => {
    const once = reserve([], ['T052-PAY-EJ2DK'], { at: '2026-12-20' })
    expect(() => reserve(once, ['T052-PAY-EJ2DK'], { at: '2026-12-20' })).toThrow(/already reserved/)
  })

  it('a reservation dated 30 February', () => {
    expect(() => reserve([], ['T052-PAY-EJ2DK'], { at: '2026-02-30' })).toThrow(/not a real/)
  })

  it('two branches allocating at once is a warning, not a failed merge', () => {
    const parsed = parseReserved({
      reservations: [
        { id: 'T052-PAY-EJ2DK', lane: 'PAY', owner: '', at: '2026-12-20', seq: 5, state: 'held' },
        { id: 'T053-PAY-2K9VD', lane: 'PAY', owner: '', at: '2026-12-20', seq: 5, state: 'held' },
      ],
    })
    expect(parsed.problems).toEqual([])
    expect(parsed.warnings).toHaveLength(1)
  })
})

describe('a command that asked for two things and got one', () => {
  it('the same flag twice, which used to keep the last value and exit 0', () => {
    const dir = scratch()
    writeFileSync(join(dir, 'CORE.md'), lane(['| T001-CORE-8Y0TP | one | todo | - | - | - |']))
    expect(main(['set', 'T001-CORE-8Y0TP', '--link', '#1', '--link', '#2', '--dir', dir])).toBe(2)
    expect(readFileSync(join(dir, 'CORE.md'), 'utf8')).not.toContain('#1')
  })
})

describe('the file the editor wrote', () => {
  it('a byte-order mark is an encoding artifact, not a broken lane', () => {
    expect(codesOf('\uFEFF' + lane(['| T001-CORE-8Y0TP | one | todo | - | - | - |']))).toEqual([])
  })

  it('CRLF line endings are a checkout, not a broken lane', () => {
    expect(codesOf(lane(['| T001-CORE-8Y0TP | one | todo | - | - | - |']).replace(/\n/g, '\r\n'))).toEqual([])
  })

  it('a lane file with the wrong case', () => {
    const dir = scratch()
    writeFileSync(join(dir, 'CORE.MD'), lane(['| T001-CORE-8Y0TP | one | todo | - | - | - |']))
    expect(readStore({ dir }).problems.map((problem) => problem.code)).toContain('lane-case')
  })

  it('a lane file that is a symlink', () => {
    const dir = scratch()
    const elsewhere = join(scratch(), 'real.md')
    writeFileSync(elsewhere, lane(['| T001-CORE-8Y0TP | one | todo | - | - | - |']))
    symlinkSync(elsewhere, join(dir, 'CORE.md'))
    expect(readStore({ dir }).problems.map((problem) => problem.code)).toContain('lane-symlink')
  })

  it('one id written twice', () => {
    const report = validateStore([
      {
        lane: 'CORE',
        text: lane([
          '| T001-CORE-8Y0TP | one | todo | - | - | - |',
          '| T001-CORE-8Y0TP | two | todo | - | - | - |',
        ]),
      },
    ])
    expect(report.problems.map((problem) => problem.code)).toContain('duplicate-id')
  })

  it('two rows claiming one number', () => {
    const report = validateStore([
      { lane: 'CORE', text: lane(['| T001-CORE-8Y0TP | one | todo | - | - | - |']) },
      { lane: 'PAY', text: lane(['| T001-PAY-2K9VD | two | todo | - | - | - |'], 'PAY') },
    ])
    expect(report.problems.map((problem) => problem.code)).toContain('number-collision')
  })
})
