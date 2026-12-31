import { describe, expect, it } from 'vitest'

import { formatKey, isKey, mintKeys, parseKey } from './key.js'
import { COLUMNS, formatLane, parseLane, type Task } from './store.js'
import { renderIndex, validateIndex, validateReports, validateStore } from './validate.js'
import { migrateLegacy, migrationFiles, normaliseStatus } from './migrate.js'
import { addTask, appendLog, updateTask } from './mutate.js'
import { VERSION } from './cli.js'
import pkg from '../package.json'

const task = (over: Partial<Task> = {}): Task => ({
  id: 'T001-CORE-8Y0TP',
  lane: 'CORE',
  title: 'a task',
  status: 'todo',
  owner: '',
  updated: '',
  links: [],
  ...over,
})

describe('keys', () => {
  it('round-trips a canonical key', () => {
    const key = parseKey('T052-PAY-EJ2DK')
    expect(key).toEqual({ family: 'serial', number: '052', lane: 'PAY', nonce: 'EJ2DK', id: 'T052-PAY-EJ2DK' })
  })

  it('refuses a short number, a lowercase lane and a non-Crockford nonce', () => {
    expect(parseKey('T52-PAY-EJ2DK')).toBeNull()
    expect(parseKey('T052-pay-EJ2DK')).toBeNull()
    // I, L, O and U are not in the alphabet: they are how a hand misreads 1 and 0.
    // A non-Crockford letter is not a serial key, but with lane paths it is a
    // human key in a lane called EI0DK; the store refuses it as `wrong-lane`
    // (no such file), which turns a typo into a refusal instead of a re-lane.
    expect(parseKey('T052-PAY-EI0DK')).toEqual({ family: 'human', number: '052', lane: 'PAY-EI0DK', id: 'T052-PAY-EI0DK' })
  })

  it('does not accept a key as a substring when asked for the whole value', () => {
    expect(isKey('see T052-PAY-EJ2DK')).toBe(false)
    expect(isKey('T052-PAY-EJ2DK')).toBe(true)
  })

  it('pads a number and mints after the highest key anywhere', () => {
    expect(formatKey(7, 'CACHE', 'ABCDE')).toBe('T007-CACHE-ABCDE')
    expect(mintKeys('PAY', ['T003-CACHE-ABCDE', 'T019-PAY-11111'], { nonce: () => 'ZZZZZ' })).toEqual(['T020-PAY-ZZZZZ'])
  })

  it('mints a run of keys without repeating a number', () => {
    const minted = mintKeys('CORE', [], { count: 3, nonce: () => 'ABCDE' })
    expect(minted).toEqual(['T001-CORE-ABCDE', 'T002-CORE-ABCDE', 'T003-CORE-ABCDE'])
  })

  it('rejects a lane that is not a lane, rather than minting a key nobody can check', () => {
    expect(() => mintKeys('pay', [])).toThrow(/lane must match/)
  })
})

describe('lane files', () => {
  it('round-trips through format and parse with nothing lost', () => {
    const tasks = [task(), task({ id: 'T002-CORE-11111', status: 'done', owner: 'openhands', updated: '2026-12-20', links: ['#18', 'vant#809'] })]
    const parsed = parseLane('CORE', formatLane('CORE', tasks))
    expect(parsed.problems).toEqual([])
    expect(parsed.tasks).toEqual(tasks)
  })

  it('sorts rows by task number, so a diff shows an addition where it happened', () => {
    const text = formatLane('CORE', [task({ id: 'T010-CORE-11111' }), task({ id: 'T002-CORE-22222' })])
    expect(text.indexOf('T002-CORE-22222')).toBeLessThan(text.indexOf('T010-CORE-11111'))
  })

  it('catches a reordered header instead of reading the wrong column as the status', () => {
    const text = formatLane('CORE', [task()]).replace(
      `| ${COLUMNS.join(' | ')} |`,
      '| id | status | title | owner | updated | links |',
    )
    const parsed = parseLane('CORE', text)
    expect(parsed.problems.map((problem) => problem.code)).toContain('bad-header')
    expect(parsed.tasks).toEqual([])
  })

  it('catches a heading that disagrees with the file lane', () => {
    const parsed = parseLane('PAY', formatLane('CORE', [task()]))
    expect(parsed.problems.map((problem) => problem.code)).toContain('bad-heading')
  })

  it('catches a CORE key sitting in the PAY file', () => {
    const parsed = parseLane('PAY', formatLane('PAY', [task()]))
    expect(parsed.problems.map((problem) => problem.code)).toContain('wrong-lane')
  })

  it('refuses a status outside the four', () => {
    const parsed = parseLane('CORE', formatLane('CORE', [task()]).replace('| todo |', '| in review |'))
    expect(parsed.problems.map((problem) => problem.code)).toContain('bad-status')
  })

  it('refuses a row with a missing cell rather than shifting the rest left', () => {
    const text = formatLane('CORE', [task()]).replace('| - | - | - |', '| - | - |')
    expect(parseLane('CORE', text).problems.map((problem) => problem.code)).toContain('bad-row')
  })

  it('refuses a date that is not a date and a ref that is not a ref', () => {
    const bad = parseLane('CORE', formatLane('CORE', [task({ updated: '20-12-2026', links: ['PR eighteen'] })]))
    expect(bad.problems.map((problem) => problem.code)).toEqual(expect.arrayContaining(['bad-date', 'bad-link']))
  })
})

describe('store rules', () => {
  it('reports a key that appears in two files once, at the second', () => {
    const files = [
      { lane: 'CORE', text: formatLane('CORE', [task()]) },
      { lane: 'PAY', text: formatLane('PAY', [task({ id: 'T001-PAY-11111', lane: 'PAY' })]) },
    ]
    const report = validateStore([...files, { lane: 'CORE', text: formatLane('CORE', [task()]), where: 'labs/tasks/CORE-again.md' }])
    expect(report.problems.filter((problem) => problem.code === 'duplicate-id')).toHaveLength(1)
  })

  it('refuses one number claimed by two lanes - the failure a per-file check cannot see', () => {
    const report = validateStore([
      { lane: 'CORE', text: formatLane('CORE', [task({ id: 'T007-CORE-11111' })]) },
      { lane: 'PAY', text: formatLane('PAY', [task({ id: 'T007-PAY-22222', lane: 'PAY' })]) },
    ])
    expect(report.problems.map((problem) => problem.message).join(' ')).toMatch(/T007 is claimed by T007-CORE-11111 and T007-PAY-22222; numbers are global/)
  })

  it('scans every key in a file, not only the first', () => {
    // The regression: a non-global pattern matched once per document, so a
    // duplicate in row three was invisible while the check reported clean.
    const text = formatLane('QOS', [
      task({ id: 'T001-QOS-11111', lane: 'QOS' }),
      task({ id: 'T002-QOS-22222', lane: 'QOS' }),
      task({ id: 'T003-QOS-33333', lane: 'QOS' }),
      task({ id: 'T002-QOS-44444', lane: 'QOS' }),
    ])
    const report = validateStore([{ lane: 'QOS', text }])
    expect(report.problems.map((problem) => problem.code)).toContain('number-collision')
  })

  it('refuses one number minted twice inside a lane', () => {
    const report = validateStore([
      {
        lane: 'QOS',
        text: formatLane('QOS', [
          task({ id: 'T001-QOS-11111', lane: 'QOS' }),
          task({ id: 'T001-QOS-22222', lane: 'QOS' }),
        ]),
      },
    ])
    const collision = report.problems.find((problem) => problem.code === 'number-collision')
    expect(collision?.message).toMatch(/one number belongs to one task/)
  })

  it('refuses a two-digit number written into prose', () => {
    const report = validateStore([{ lane: 'CORE', text: `${formatLane('CORE', [task()])}\nSee T12-CORE-ABCDE.\n` }])
    expect(report.problems.map((problem) => problem.code)).toContain('short-key')
  })

  it('names a report whose task does not exist', () => {
    const problems = validateReports(
      [{ where: 'labs/reports/r.md', text: 'shipped T999-GHOST-11111' }],
      [task()],
    )
    expect(problems).toHaveLength(1)
    expect(problems[0].message).toContain('T999-GHOST-11111')
  })
})

describe('migration off the single table', () => {
  const legacy = `# TASKS

Intro prose.

| id | title | status | notes |
| --- | --- | --- | --- |
| T001-CORE-8Y0TP | the first | done | shipped in #18; byte budget |
| T002-PAY-EJ2DK | the second | In Progress | waiting on the store |
| T003-SITE-AAAAA | the third | todo | - |

## Session 2026-12-20

Some prose about the day.

Another line.
`

  it('splits rows into lanes and sections into dated logs', () => {
    const migration = migrateLegacy(legacy, '2026-12-21')
    expect(Object.keys(migration.lanes).sort()).toEqual(['CORE', 'PAY', 'SITE'])
    expect(migration.lanes.CORE[0]).toMatchObject({ id: 'T001-CORE-8Y0TP', status: 'done', links: [] })
    // The intro above the table is prose too, so it is a third entry - filed
    // under the run date, the way every undated line is.
    const dates = migration.logs.map((log) => log.date).sort()
    expect(dates).toEqual(['2026-12-20', '2026-12-21', '2026-12-21'])
  })

  it('carries the notes column into the log rather than dropping it', () => {
    const text = migrationFiles(migrateLegacy(legacy, '2026-12-21')).find((file) => file.path === 'log/2026-12-21.md')?.text ?? ''
    expect(text).toMatch(/T001-CORE-8Y0TP/)
    expect(text).toMatch(/byte budget/)
    // The empty note is not a line about nothing.
    expect(text).not.toMatch(/T003-SITE-AAAAA/)
  })

  it('keeps a table row out of the log it belongs to', () => {
    const logs = migrationFiles(migrateLegacy(legacy, '2026-12-21')).filter((file) => file.path === 'log/2026-12-20.md')
    expect(logs).toHaveLength(1)
    expect(logs[0].text).toMatch(/Some prose about the day/)
    expect(logs[0].text).not.toMatch(/\|\s*---/)
  })

  it('keeps an undated section instead of dropping the prose nobody dated', () => {
    const text = `# Tasks

An intro that describes the old file and is not work.

## Initial stamp

- replace the landing
- replace the docs home

## 2026-12-20 - adoption

Dated work.
`
    const migration = migrateLegacy(text, '2026-12-21')
    // The heading is kept as a heading, so the file the migration writes still
    // says "Initial stamp" - a body-only check would miss what a reader sees.
    const bodies = migrationFiles(migration)
      .map((file) => file.text)
      .join('\n')
    expect(bodies).toContain('## Initial stamp')
    expect(bodies).toContain('replace the landing')
    expect(bodies).toContain('2026-12-20')
    // The intro describes the file being retired rather than the work, and it is
    // still carried: a migration that decides which prose was worth keeping is a
    // migration that loses the paragraph saying why the repo exists.
    expect(bodies).toContain('An intro that describes the old file')
  })

  it('normalises the status spellings a hand writes', () => {
    expect(normaliseStatus('In Progress')).toBe('in progress')
    expect(normaliseStatus('WIP')).toBe('in progress')
    expect(normaliseStatus('done ✅')).toBe('done')
    expect(normaliseStatus('blocked on review')).toBe('blocked')
    expect(normaliseStatus('nonsense')).toBeNull()
  })

  it('reports an unknown status instead of inventing one, and still keeps the task', () => {
    const migration = migrateLegacy('| id | t | s | n |\n| --- | --- | --- | --- |\n| T001-CORE-8Y0TP | x | in review | - |\n', '2026-12-21')
    expect(migration.problems.join(' ')).toMatch(/in review/)
    expect(migration.lanes.CORE[0].status).toBe('todo')
  })

  it('writes a store that validates clean', () => {
    const files = migrationFiles(migrateLegacy(legacy, '2026-12-21')).filter((file) => !file.path.startsWith('log/'))
    const report = validateStore(files.map((file) => ({ lane: file.path.replace('.md', ''), text: file.text })))
    expect(report.problems).toEqual([])
  })
})

describe('mutations', () => {
  it('adds a row with a minted key and reads it back through a format round-trip', () => {
    const { task, tasks } = addTask([], {
      lane: 'PAY',
      title: 'write the producer',
      owner: 'openhands',
      updated: '2026-12-21',
      links: ['dhaupin/appstruct#26'],
      existing: [],
    })
    expect(parseKey(task.id)?.lane).toBe('PAY')
    expect(task.status).toBe('todo')

    const text = formatLane('PAY', tasks)
    const parsed = parseLane('PAY', text)
    expect(parsed.problems).toEqual([])
    expect(parsed.tasks).toHaveLength(1)
    expect(parsed.tasks[0].links).toEqual(['dhaupin/appstruct#26'])
  })

  it('refuses what the table cannot represent', () => {
    // A pipe would split the cell, a newline would end the row: both would read
    // back as a different task than the one written.
    expect(() => addTask([], { lane: 'PAY', title: 'a | b', existing: [] })).toThrow(/cannot contain/)
    expect(() => addTask([], { lane: 'PAY', title: 'a\nb', existing: [] })).toThrow(/one line/)
    expect(() => addTask([], { lane: 'PAY', title: 'x', status: 'doing' as never, existing: [] })).toThrow(/not one of/)
    expect(() => addTask([], { lane: 'PAY', title: 'x', links: ['no-ref'], existing: [] })).toThrow(/is not a ref/)
    expect(() => addTask([], { lane: 'PAY', title: 'x', updated: '21-12-2026', existing: [] })).toThrow(/YYYY-MM-DD/)
    expect(() => addTask([], { lane: 'PAY', title: 'x', owner: 'a|b', existing: [] })).toThrow(/owner cannot contain/)
  })

  it('closes a row and unions links instead of replacing them', () => {
    const { tasks } = addTask([], { lane: 'PAY', title: 'ship it', existing: [], links: ['#26'] })
    const [only] = tasks
    const { task } = updateTask(tasks, only.id, { status: 'done', updated: '2026-12-22' })
    expect(task.status).toBe('done')
    expect(task.links).toEqual(['#26'])
    expect(task.updated).toBe('2026-12-22')
  })

  it('refuses to update a key that is not in the lane', () => {
    expect(() => updateTask([], 'T001-PAY-8Y0TP', { status: 'done' })).toThrow(/no task/)
  })

  it('formatLane refuses a cell it cannot round-trip', () => {
    expect(() => formatLane('PAY', [task({ title: 'a|b' })])).toThrow(/cannot format/)
  })
})

describe('log', () => {
  it('starts a dated file with the heading and the entry', () => {
    const text = appendLog(null, '2026-12-21', { heading: 'Session', body: 'Did a thing.' })
    expect(text).toBe('# 2026-12-21\n\n## Session\n\nDid a thing.\n')
  })

  it('appends without touching what is already there', () => {
    const first = appendLog(null, '2026-12-21', { heading: 'One', body: 'first' })
    const second = appendLog(first, '2026-12-21', { heading: 'Two', body: 'second' })
    expect(second.startsWith(first)).toBe(true)
    expect(second).toContain('## Two\n\nsecond')
    expect(second.match(/^# 2026-12-21$/gm)).toHaveLength(1)
  })

  it('refuses a body that is really a heading, a missing date heading and a bad date', () => {
    expect(() => appendLog(null, '2026-12-21', { body: '## nope' })).toThrow(/use --title/)
    expect(() => appendLog('# 2026-12-20\n', '2026-12-21', { body: 'x' })).toThrow(/no "# 2026-12-21"/)
    expect(() => appendLog(null, '21/12/2026', { body: 'x' })).toThrow(/YYYY-MM-DD/)
  })
})

describe('row order', () => {
  it('reports a row that sits below a higher number, and fmt is the fix', () => {
    const text = `# PAY\n\n| id | title | status | owner | updated | links |\n| --- | --- | --- | --- | --- | --- |\n| T002-PAY-8Y0TP | b | todo | - | - | - |\n| T001-PAY-3EVHT | a | todo | - | - | - |\n`
    const parsed = parseLane('PAY', text)
    expect(parsed.problems.map((p) => p.code)).toEqual(['row-order'])
    expect(parseLane('PAY', formatLane('PAY', parsed.tasks)).problems).toEqual([])
  })
})

describe('the index is a receipt', () => {
  const report = {
    tasks: [task({ id: 'T001-PAY-8Y0TP', lane: 'PAY', status: 'todo' })],
    problems: [],
    counts: { PAY: { todo: 1 } },
  }

  it('is clean when the file is what the rows render to', () => {
    expect(validateIndex(report, ['PAY'], renderIndex(report, ['PAY']))).toEqual([])
  })

  it('reports a missing index and a stale one', () => {
    expect(validateIndex(report, ['PAY'], null).map((p) => p.code)).toEqual(['stale-index'])
    expect(validateIndex(report, ['PAY'], renderIndex(report, ['PAY']).replace('| 1 |', '| 0 |')).map((p) => p.code)).toEqual(['stale-index'])
  })
})

describe('the bin', () => {
  it('answers --version with the package version', () => {
    // The release ladder probes an installed bin for its version, so the two
    // have to agree.
    expect(VERSION).toBe(pkg.version)
  })
})
