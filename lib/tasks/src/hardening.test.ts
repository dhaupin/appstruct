import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { createJournal } from '@creadev.org/event'
import { afterEach, describe, expect, it } from 'vitest'

import { formatHumanKey, isKey, isLink, keyOrder, mintSlotKeys, mintKeys, parseIdConfig, parseKey, slotFor } from './key.js'
import { cellIsClean, formatLane, isError, isRealDate, parseLane, type Task } from './store.js'
import { addTask, appendLog, claimTask, releaseTask } from './mutate.js'
import { readStore } from './read.js'
import { formatReserved, parseReserved, releaseReservation, reserve, reservedKeys } from './reserved.js'
import { migrateLegacy, migrationFiles } from './migrate.js'
import { renderIndex, validateIndex, validateReports, validateReservations, validateStore } from './validate.js'
import { main as cliMain, withLock, writeAtomic } from './cli.js'

/** Run the CLI without its output landing in the suite's log. */
const main = (argv: string[]): number => {
  const log = console.log
  const error = console.error
  console.log = () => {}
  console.error = () => {}
  try {
    return cliMain(argv)
  } finally {
    console.log = log
    console.error = error
  }
}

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

const lane = (rows: string[], name = 'CORE'): string =>
  [`# ${name}`, '', '| id | title | status | owner | updated | links |', '| --- | --- | --- | --- | --- | --- |', ...rows, ''].join('\n')

const dirs: string[] = []
const scratch = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'tasks-test-'))
  dirs.push(dir)
  return dir
}
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

describe('the mint that produced TNaN', () => {
  it('ignores diff keys when counting serial numbers', () => {
    // Before: Number(undefined) was NaN, so one diff key in the store minted
    // TNaN-CORE-XXXXX - a key the package's own validator refuses.
    expect(mintKeys('PAY', ['T0Q7XA-CORE-ABCDE', 'T052-PAY-EJ2DK'], { nonce: () => 'AAAAA' })).toEqual(['T053-PAY-AAAAA'])
    expect(mintKeys('PAY', ['T0Q7XA-CORE-ABCDE'], { nonce: () => 'AAAAA' })).toEqual(['T001-PAY-AAAAA'])
  })

  it('counts legacy keys, because they hold numbers', () => {
    expect(mintKeys('PAY', ['T052-PAY'], { nonce: () => 'AAAAA' })).toEqual(['T053-PAY-AAAAA'])
  })

  it('refuses a store whose config says serial but whose rows are diff keys', () => {
    const tasks = [task({ id: 'T0Q7XA-CORE-ABCDE' })]
    expect(() => addTask(tasks, { lane: 'CORE', title: 'x', existing: tasks.map((t) => t.id), id: { family: 'serial' } })).toThrow(
      /holds slot keys/,
    )
  })

  it('mints a key that parses back, every time', () => {
    const existing = ['T0Q7XA-CORE-ABCDE', 'T009-CACHE-11111', 'T1KG0-PAY-ABCDE']
    for (const key of mintKeys('PAY', existing, { count: 3, nonce: () => 'AAAAA' })) expect(parseKey(key)).not.toBeNull()
  })
})

describe('numbers are global or per lane, by policy', () => {
  it('refuses one number in two lanes under the global policy', () => {
    const report = validateStore([
      { lane: 'CORE', text: lane(['| T259-CORE-HC8D5 | one | todo | - | - | - |']) },
      { lane: 'SQL', text: lane(['| T259-SQL-QYCFV | two | todo | - | - | - |'], 'SQL') },
    ])
    expect(report.problems.map((problem) => problem.code)).toEqual(['number-collision'])
  })

  it('allows it under the lane policy, which is what mycelium has always run', () => {
    const files = [
      { lane: 'CORE', text: lane(['| T259-CORE-HC8D5 | one | todo | - | - | - |']) },
      { lane: 'SQL', text: lane(['| T259-SQL-QYCFV | two | todo | - | - | - |'], 'SQL') },
    ]
    expect(validateStore(files, { numbers: 'lane' }).problems).toEqual([])
  })

  it('still refuses two tasks sharing a number inside one lane under the lane policy', () => {
    const report = validateStore(
      [{ lane: 'CORE', text: lane(['| T259-CORE-HC8D5 | one | todo | - | - | - |', '| T259-CORE-QYCFV | two | todo | - | - | - |']) }],
      { numbers: 'lane' },
    )
    expect(report.problems.map((problem) => problem.code)).toEqual(['number-collision'])
  })

  it('counts per lane when minting under the lane policy', () => {
    // CORE is at 259, PAY at 7: a global counter would push PAY to 260.
    const existing = ['T259-CORE-HC8D5', 'T007-PAY-11111']
    expect(mintKeys('PAY', existing, { numbers: 'lane', nonce: () => 'AAAAA' })).toEqual(['T008-PAY-AAAAA'])
    expect(mintKeys('PAY', existing, { numbers: 'global', nonce: () => 'AAAAA' })).toEqual(['T260-PAY-AAAAA'])
  })

  it('reads the policy out of tasks.config.json, and refuses a typo', () => {
    expect(parseIdConfig({ id: { numbers: 'lane' } }).numbers).toBe('lane')
    expect(() => parseIdConfig({ id: { numbers: 'lanes' } })).toThrow(/numbers must be/)
    expect(parseIdConfig({ id: { numbers: 'path' } }).numbers).toBe('path')
  })
})

describe('human keys without a nonce', () => {
  it('parses, keeps its number and formats without a trailing dash', () => {
    expect(parseKey('T052-PAY')).toEqual({ family: 'human', number: '052', lane: 'PAY', id: 'T052-PAY' })
    expect(formatHumanKey(52, 'PAY')).toBe('T052-PAY')
    expect(isKey('T052-PAY')).toBe(true)
  })

  it('still reads a serial key as serial, not as a legacy key plus junk', () => {
    expect(parseKey('T052-PAY-EJ2DK')?.family).toBe('serial')
    expect(parseKey('T052-PAY-EJ2DK')?.id).toBe('T052-PAY-EJ2DK')
  })

  it('orders with the numbered keys, before the diff keys', () => {
    const sorted = ['T0FW24-PAY-AAAAA', 'T052-PAY', 'T009-CORE-11111'].sort(keyOrder)
    expect(sorted).toEqual(['T009-CORE-11111', 'T052-PAY', 'T0FW24-PAY-AAAAA'])
  })

  it('is a warning in a store, not an error', () => {
    const report = validateStore([{ lane: 'CORE', text: lane(['| T012-CORE | old | done | - | - | - |']) }])
    expect(report.problems.map((problem) => problem.code)).toEqual(['legacy-key'])
    expect(report.problems.every((problem) => !isError(problem))).toBe(true)
    expect(report.tasks).toHaveLength(1)
  })
})

describe('a link can name a task, not only an issue', () => {
  it('accepts issue refs, keys, and a sibling repo qualified key', () => {
    expect(isLink('#25')).toBe(true)
    expect(isLink('vant#809')).toBe(true)
    expect(isLink('dhaupin/appstruct#26')).toBe(true)
    expect(isLink('T052-PAY-EJ2DK')).toBe(true)
    expect(isLink('vant:T052-PAY-EJ2DK')).toBe(true)
  })

  it('still refuses prose', () => {
    expect(isLink('blocked on the other one')).toBe(false)
    // A truncated nonce is a *shape-valid* human key now - lane `PAY-EJ2D` - so
    // the grammar cannot refuse it. The resolver does: a local key that names no
    // row is `dangling-link`, and a reference is not a claim.
    expect(isLink('T052-PAY-EJ2D')).toBe(true)
  })

  it('round-trips a dependency through a lane file', () => {
    const text = formatLane('CORE', [task({ links: ['#18', 'T052-PAY-EJ2DK', 'vant:T009-PAY-11111'] })])
    const parsed = parseLane('CORE', text)
    expect(parsed.problems).toEqual([])
    expect(parsed.tasks[0].links).toEqual(['#18', 'T052-PAY-EJ2DK', 'vant:T009-PAY-11111'])
  })
})

describe('cells hold no control or bidi characters', () => {
  it('refuses an ANSI escape in a title, by name', () => {
    expect(() => addTask([], { lane: 'CORE', title: 'deploy \u001b]0;pwned\u0007 now', existing: [] })).toThrow(/control or bidi/)
  })

  it('refuses a right-to-left override that makes a filename read backwards', () => {
    expect(() => addTask([], { lane: 'CORE', title: 'safe\u202egnp.exe', existing: [] })).toThrow(/control or bidi/)
  })

  it('refuses to format a row a hand put one in', () => {
    expect(() => formatLane('CORE', [task({ title: 'tab\there' })])).toThrow(/control or bidi/)
  })

  it('reports one a hand wrote into a lane file', () => {
    const parsed = parseLane('CORE', lane(['| T001-CORE-8Y0TP | a \u001b[2J title | todo | - | - | - |']))
    expect(parsed.problems.map((problem) => problem.code)).toContain('control-char')
  })
})

describe('an allocated key is a record, not a print', () => {
  it('reserves, numbers by seq, and keeps released entries so a number is not reused', () => {
    const first = reserve([], ['T001-CORE-AAAAA'], { owner: 'agent-a', at: '2026-12-28' })
    const second = reserve(first, ['T002-CORE-BBBBB'], { at: '2026-12-28' })
    expect(second.map((entry) => entry.seq)).toEqual([1, 2])
    const released = releaseReservation(second, 'T001-CORE-AAAAA')
    expect(released[0].state).toBe('released')
    expect(reservedKeys(released)).toEqual(['T001-CORE-AAAAA', 'T002-CORE-BBBBB'])
    expect(parseReserved(JSON.parse(formatReserved(released))).reservations).toEqual(released)
  })

  it('refuses a reservation for something that is not a key', () => {
    expect(() => reserve([], ['T1-CORE'], { at: '2026-12-28' })).toThrow(/not a task key/)
  })

  it('adopts a reserved key with add --key instead of minting a second number', () => {
    const { task: added } = addTask([], { lane: 'PAY', title: 'x', existing: [], key: 'T052-PAY-EJ2DK', id: { family: 'serial' } })
    expect(added.id).toBe('T052-PAY-EJ2DK')
    expect(() => addTask([], { lane: 'PAY', title: 'x', existing: ['T052-PAY-EJ2DK'], key: 'T052-PAY-EJ2DK' })).toThrow(/already in the store/)
    expect(() => addTask([], { lane: 'CORE', title: 'x', existing: [], key: 'T052-PAY-EJ2DK' })).toThrow(/this row is in CORE/)
  })

  it('warns about an orphan and a stale reservation, and ignores a released one', () => {
    const problems = validateReservations(
      [
        { id: 'T001-CORE-AAAAA', lane: 'CORE', owner: '', at: '2026-12-01', seq: 1, state: 'held' },
        { id: 'T002-CORE-BBBBB', lane: 'CORE', owner: '', at: '2026-12-27', seq: 2, state: 'held' },
        { id: 'T003-CORE-CCCCC', lane: 'CORE', owner: '', at: '2026-12-01', seq: 3, state: 'released' },
      ],
      [task({ id: 'T002-CORE-BBBBB', status: 'done' })],
      { today: '2026-12-28' },
    )
    expect(problems.map((problem) => problem.code).sort()).toEqual(['orphan-reservation', 'stale-reservation'])
    expect(problems.every((problem) => !isError(problem))).toBe(true)
  })
})

describe('claiming work so two agents do not start it twice', () => {
  it('refuses a second owner, takes over with force, and refuses a done row', () => {
    const tasks = [task()]
    const claimed = claimTask(tasks, tasks[0].id, 'agent-a', { updated: '2026-12-28' })
    expect(claimed.task).toMatchObject({ owner: 'agent-a', status: 'in progress' })
    expect(() => claimTask(claimed.tasks, tasks[0].id, 'agent-b')).toThrow(/held by agent-a/)
    expect(claimTask(claimed.tasks, tasks[0].id, 'agent-b', { force: true }).previousOwner).toBe('agent-a')
    expect(() => claimTask([task({ status: 'done' })], task().id, 'agent-b')).toThrow(/is done/)
  })

  it('releases the owner and leaves the status alone', () => {
    const { tasks } = claimTask([task()], task().id, 'agent-a')
    const released = releaseTask(tasks, task().id)
    expect(released.task).toMatchObject({ owner: '', status: 'in progress' })
  })
})

describe('a report citing a sibling repo is a reference, not a claim', () => {
  it('grades only keys that belong to this store lanes', () => {
    const tasks = [task()]
    const reports = [{ where: 'labs/reports/R.md', text: 'built on T316-SYN-P0QY8 and T999-CORE-AAAAA' }]
    const problems = validateReports(reports, tasks, ['CORE'])
    expect(problems.map((problem) => problem.message)).toEqual(['T999-CORE-AAAAA is not listed in any lane file'])
  })

  it('resolves a citation that drops the nonce, which is how every report is named', () => {
    // The report is T421_SQL_IMPLICIT_CROSS_JOIN.md; the row is T421-SQL-2K9VD.
    const tasks = [task({ id: 'T421-SQL-2K9VD', lane: 'SQL' })]
    expect(validateReports([{ where: 'R.md', text: 'T421-SQL' }], tasks, ['SQL'])).toEqual([])
    expect(validateReports([{ where: 'R.md', text: 'T422-SQL' }], tasks, ['SQL'])).toHaveLength(1)
  })

  it('grades everything when no lanes are given, the pre-existing behaviour', () => {
    expect(validateReports([{ where: 'R.md', text: 'T316-SYN-P0QY8' }], [])).toHaveLength(1)
  })
})

describe('a key named in prose is a citation, not a second row', () => {
  it('does not call a repeated mention a duplicate', () => {
    const rows = [
      '| T461-OPS-63WPQ | cleanup, and T461-OPS-63WPQ timing claims dropped | done | - | - | - |',
      '| T462-OPS-11111 | follow-up to T461-OPS-63WPQ | todo | - | - | - |',
    ]
    const report = validateStore([{ lane: 'OPS', text: lane(rows, 'OPS') }])
    expect(report.problems).toEqual([])
    expect(report.tasks).toHaveLength(2)
  })

  it('still refuses the same key listed as a row twice', () => {
    const rows = [
      '| T461-OPS-63WPQ | one | done | - | - | - |',
      '| T461-OPS-63WPQ | the same key again | todo | - | - | - |',
    ]
    expect(validateStore([{ lane: 'OPS', text: lane(rows, 'OPS') }]).problems.map((p) => p.code)).toEqual(['duplicate-id'])
  })
})

describe('a store that reads as empty is refused', () => {
  it('fails when the directory holds no lane file at all', () => {
    const dir = scratch()
    const store = readStore({ dir })
    expect(store.problems.map((problem) => problem.code)).toContain('no-lanes')
  })

  it('names a symlinked lane instead of skipping it', () => {
    const dir = scratch()
    const elsewhere = join(scratch(), 'real.md')
    writeFileSync(elsewhere, lane(['| T001-CORE-8Y0TP | one | todo | - | - | - |']))
    symlinkSync(elsewhere, join(dir, 'CORE.md'))
    const store = readStore({ dir })
    expect(store.problems.map((problem) => problem.code)).toContain('lane-symlink')
    expect(store.report.tasks).toHaveLength(0)
  })

  it('names a lane file with the wrong case', () => {
    const dir = scratch()
    writeFileSync(join(dir, 'CORE.MD'), lane(['| T001-CORE-8Y0TP | one | todo | - | - | - |']))
    expect(readStore({ dir }).problems.map((problem) => problem.code)).toContain('lane-case')
  })

  it('reads the numbers policy from the store config, and names a broken one', () => {
    const dir = scratch()
    writeFileSync(join(dir, 'CORE.md'), lane(['| T259-CORE-HC8D5 | one | todo | - | - | - |']))
    writeFileSync(join(dir, 'SQL.md'), lane(['| T259-SQL-QYCFV | two | todo | - | - | - |'], 'SQL'))
    writeFileSync(join(dir, 'tasks.config.json'), JSON.stringify({ id: { numbers: 'lane' } }))
    expect(readStore({ dir }).problems.map((problem) => problem.code)).not.toContain('number-collision')

    writeFileSync(join(dir, 'tasks.config.json'), JSON.stringify({ id: { numbers: 'lanes' } }))
    const broken = readStore({ dir })
    expect(broken.problems.map((problem) => problem.code)).toContain('bad-config')
  })
})

describe('the index is a receipt, so a stale one warns', () => {
  it('warns rather than failing, and fails only under --strict', () => {
    const dir = scratch()
    writeFileSync(join(dir, 'CORE.md'), lane(['| T001-CORE-8Y0TP | one | todo | - | - | - |']))
    expect(main(['check', '--dir', dir])).toBe(0)
    expect(main(['check', '--dir', dir, '--strict'])).toBe(1)
    expect(main(['fmt', '--dir', dir])).toBe(0)
    expect(main(['check', '--dir', dir, '--strict'])).toBe(0)
  })

  it('still reports a mismatch as a problem a rewrite repairs', () => {
    const report = validateStore([{ lane: 'CORE', text: lane([]) }])
    expect(validateIndex(report, ['CORE'], '# Tasks\n')[0].severity).toBe('warning')
  })
})

describe('the migration refuses to hand back an empty store', () => {
  it('refuses a session log whose keys live in prose', () => {
    const text = ['# Tasks', '', '## 2026-12-19b -- task keys: T001-SYN-4CY3K', '', 'Task key: T001-SYN-4CY3K', ''].join('\n')
    const migration = migrateLegacy(text, '2026-12-28')
    expect(migration.lanes).toEqual({})
    expect(migration.refusal).toMatch(/session log, not a task table/)
    const dir = scratch()
    writeFileSync(join(dir, 'TASKS.md'), text)
    expect(main(['migrate', join(dir, 'TASKS.md'), '--out', join(dir, 'tasks'), '--date', '2026-12-28'])).toBe(1)
  })

  it('keeps a suffixed session heading on its own day, heading intact', () => {
    const text = ['## 2026-12-14b -- round 117: the ink is a PIXEL', '', 'Did the work.', '', '## 2026-12-15 -- next', '', 'More.', ''].join('\n')
    const files = migrationFiles(migrateLegacy(text, '2026-12-28'))
    expect(files.map((file) => file.path)).toEqual(['log/2026-12-14.md', 'log/2026-12-15.md'])
    expect(files[0].text).toContain('## 2026-12-14b -- round 117: the ink is a PIXEL')
    expect(files[0].text).toContain('# 2026-12-14')
  })

  it('carries a nonce-less legacy row into its lane instead of the prose', () => {
    const text = ['| id | title | status | notes |', '| --- | --- | --- | --- |', '| T012-CORE | the old one | done | shipped in 0.1 |', ''].join('\n')
    const migration = migrateLegacy(text, '2026-12-28')
    expect(migration.refusal).toBeNull()
    expect(migration.lanes.CORE.map((task) => task.id)).toEqual(['T012-CORE'])
    expect(migration.logs.some((log) => log.body.includes('shipped in 0.1'))).toBe(true)
  })
})

describe('an all-digit slot is stepped over, not a failure', () => {
  it('refuses the slot by name, with the real reason', () => {
    // 00:32Z on the epoch day is minute 32: 00010, all digits.
    expect(() => slotFor(new Date('2026-01-01T00:32:00Z'))).toThrow(/all digits/)
  })

  it('mints from the next minute instead of failing one allocation in 335', () => {
    // Minutes 32..41 are all digits (00010..00019); the first slot with a
    // letter is 42 -> 0001A.
    const [key] = mintSlotKeys('CORE', [], { now: new Date('2026-01-01T00:32:00Z'), nonce: () => 'AAAAA' })
    expect(parseKey(key)?.family).toBe('slot')
    expect(key).toBe('T0001A-CORE-AAAAA')
  })
})

describe('writers are atomic and serialised', () => {
  it('leaves no temp file and lands the whole text', () => {
    const dir = scratch()
    const path = join(dir, 'CORE.md')
    writeAtomic(path, 'hello')
    expect(readFileSync(path, 'utf8')).toBe('hello')
    expect(readdirSync(dir)).toEqual(['CORE.md'])
  })

  it('holds the lock for the whole callback and releases it', () => {
    const dir = scratch()
    expect(withLock(dir, () => 'done')).toBe('done')
    expect(readdirSync(dir)).toEqual([])
  })

  it('gives up rather than run concurrently with a live holder', () => {
    const dir = scratch()
    mkdirSync(join(dir, '.lock'))
    expect(() => withLock(dir, () => 'never', { waitMs: 60 })).toThrow(/holds .*\.lock/)
  })

  it('steals a lock left behind by a dead process', () => {
    const dir = scratch()
    const lock = join(dir, '.lock')
    mkdirSync(lock)
    const old = new Date(Date.now() - 120_000)
    utimesSync(lock, old, old)
    expect(withLock(dir, () => 'ran', { waitMs: 200 })).toBe('ran')
  })

  it('refuses a flag the command does not take, instead of ignoring it', () => {
    const dir = scratch()
    writeFileSync(join(dir, 'CORE.md'), lane([]))
    expect(main(['add', '--dir', dir, '--lane', 'CORE', '--titel', 'oops', '--date', '2026-12-28'])).toBe(2)
    expect(main(['list', '--dir', dir, '--ownr', 'x'])).toBe(2)
  })
})

describe('the CLI files a row and a claim', () => {
  it('adds, filters by owner, claims, and refuses a second claim', () => {
    const dir = scratch()
    expect(main(['add', '--dir', dir, '--lane', 'CORE', '--title', 'one', '--date', '2026-12-28'])).toBe(0)
    expect(main(['add', '--dir', dir, '--lane', 'CORE', '--title', 'two', '--owner', 'agent-a', '--date', '2026-12-28'])).toBe(0)
    expect(main(['list', '--dir', dir, '--owner', 'agent-a'])).toBe(0)

    const key = parseLane('CORE', readFileSync(join(dir, 'CORE.md'), 'utf8')).tasks[0].id
    expect(main(['claim', key, '--dir', dir, '--owner', 'agent-a', '--date', '2026-12-28'])).toBe(0)
    expect(main(['claim', key, '--dir', dir, '--owner', 'agent-b', '--date', '2026-12-28'])).toBe(2)
    expect(main(['release', key, '--dir', dir, '--date', '2026-12-28'])).toBe(0)
    expect(main(['claim', key, '--dir', dir, '--owner', 'agent-b', '--date', '2026-12-28'])).toBe(0)
  })

  it('adopts a reserved key and marks the reservation released', () => {
    const dir = scratch()
    expect(main(['mint', '--dir', dir, '--lane', 'CORE', '--date', '2026-12-28'])).toBe(0)
    const reserved = parseReserved(JSON.parse(readFileSync(join(dir, 'reserved.json'), 'utf8'))).reservations
    expect(reserved).toHaveLength(1)
    expect(main(['add', '--dir', dir, '--key', reserved[0].id, '--title', 'adopted', '--date', '2026-12-28'])).toBe(0)
    expect(parseLane('CORE', readFileSync(join(dir, 'CORE.md'), 'utf8')).tasks[0].id).toBe(reserved[0].id)
    expect(parseReserved(JSON.parse(readFileSync(join(dir, 'reserved.json'), 'utf8'))).reservations[0].state).toBe('released')
  })

  it('grades the reports beside the store, not beside the process', () => {
    const root = scratch()
    const dir = join(root, 'labs', 'tasks')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'CORE.md'), lane([]))
    mkdirSync(join(root, 'labs', 'reports'), { recursive: true })
    writeFileSync(join(root, 'labs', 'reports', 'R.md'), 'see T999-CORE-AAAAA')
    expect(main(['check', '--dir', dir])).toBe(1)
    expect(main(['check', '--dir', dir, '--reports', scratch()])).toBe(0)
  })
})

describe('a key in the wrong directory', () => {
  const store = (dir: string): void => {
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'CORE.md'), lane(['| T001-CORE-8Y0TP | a task | todo | - | - | - |']))
  }

  // The row is in the store; the user is not. "no task T001-CORE-8Y0TP in CORE.md"
  // reads as a missing row and sends them looking in the file they just wrote.
  it('says which store is missing, not which row', () => {
    const here = scratch()
    const there = join(here, 'labs', 'tasks')
    store(there)
    const errors: string[] = []
    const error = console.error
    console.error = (...args: unknown[]) => void errors.push(args.join(' '))
    try {
      // Not the silencing `main` above: this test is about what gets said.
      expect(cliMain(['close', 'T001-CORE-8Y0TP', '--dir', here])).toBe(2)
    } finally {
      console.error = error
    }
    const said = errors.join('\n')
    expect(said).toContain('no store at')
    expect(said).toContain('CORE.md is not there')
    expect(said).not.toContain('no task')
  })

  it('still closes a row that is there', () => {
    const dir = scratch()
    store(dir)
    expect(main(['close', 'T001-CORE-8Y0TP', '--dir', dir])).toBe(0)
    expect(readFileSync(join(dir, 'CORE.md'), 'utf8')).toContain('| T001-CORE-8Y0TP | a task | done |')
  })
})

describe('a date the calendar does not have is not a date', () => {
  it('refuses an impossible day in a row that every other gate would pass', () => {
    const problems = parseLane('PAY', lane(['| T052-PAY-EJ2DK | a title | todo | - | 2026-02-30 | - |'], 'PAY')).problems
    expect(problems.map((problem) => problem.code)).toContain('bad-date')
    expect(problems.find((problem) => problem.code === 'bad-date')?.message).toMatch(/not a real YYYY-MM-DD/)
  })

  it('keeps a leap day that exists and refuses one that does not', () => {
    expect(isRealDate('2024-02-29')).toBe(true)
    expect(isRealDate('2026-02-29')).toBe(false)
    expect(isRealDate('2026-13-01')).toBe(false)
    expect(isRealDate('2026-12-31')).toBe(true)
  })

  it('refuses to write a row, a log entry or a migration dated with one', () => {
    expect(() => addTask([], { lane: 'PAY', title: 'x', updated: '2026-13-45', existing: [] })).toThrow(/not a real/)
    expect(() => appendLog(null, '2026-02-30', { body: 'prose' })).toThrow(/not a real/)
    expect(() => migrateLegacy('# x', '2026-02-30')).toThrow(/must be a real/)
  })

  it('refuses a log file named for a day that never happened', () => {
    const dir = scratch()
    writeFileSync(join(dir, 'CORE.md'), lane(['| T001-CORE-8Y0TP | one | todo | - | - | - |']))
    mkdirSync(join(dir, 'log'))
    writeFileSync(join(dir, 'log', '2026-02-30.md'), '# 2026-02-30\n')
    expect(readStore({ dir }).problems.map((problem) => problem.code)).toContain('bad-log-name')
  })

  it('files a section dated with one under the run date instead of writing an unreadable log', () => {
    const migration = migrateLegacy('## 2026-02-30\n\nsome prose\n', '2026-12-20')
    expect(migration.logs.map((log) => log.date)).toEqual(['2026-12-20'])
    expect(migration.problems.join(' ')).toMatch(/2026-02-30 is not a real date/)
  })
})

describe('a slot comes from a clock that exists', () => {
  it('refuses an invalid clock by name, not as an encoding accident', () => {
    expect(() => slotFor(new Date('nope'))).toThrow(/needs a real instant/)
    expect(() => mintSlotKeys('CORE', [], { now: new Date('nope') })).toThrow(/needs a real instant/)
  })

  it('refuses an epoch the calendar does not have', () => {
    expect(() => slotFor(new Date('2026-06-01T00:00:00Z'), '2026-02-30')).toThrow(/not a real date/)
  })
})

describe('a cell renders as what it holds', () => {
  it('refuses the format characters that reorder or hide, not only the C ranges', () => {
    for (const char of ['\u061C', '\u00AD', '\u180E', '\u2028', '\u2029']) {
      expect(cellIsClean(char), JSON.stringify(char)).toBe(false)
    }
    expect(cellIsClean('a title a person wrote')).toBe(true)
  })
})

describe('a reservation is one allocation', () => {
  it('refuses to reserve the same key twice', () => {
    const once = reserve([], ['T052-PAY-EJ2DK'], { at: '2026-12-20' })
    expect(() => reserve(once, ['T052-PAY-EJ2DK'], { at: '2026-12-20' })).toThrow(/already reserved/)
  })

  it('warns when two entries share a seq, because that is a merge, not a failure', () => {
    const raw = {
      reservations: [
        { id: 'T052-PAY-EJ2DK', lane: 'PAY', owner: '', at: '2026-12-20', seq: 4, state: 'held' },
        { id: 'T053-PAY-2K9VD', lane: 'PAY', owner: '', at: '2026-12-20', seq: 4, state: 'held' },
      ],
    }
    const parsed = parseReserved(raw)
    expect(parsed.problems).toEqual([])
    expect(parsed.warnings.join(' ')).toMatch(/seq 4 is also used by #0/)
  })

  it('keeps a merged reserved.json passing the gate, since the file asks for both sides', () => {
    // Two branches allocated at once and the merge kept both, which is what the
    // file's own header tells a person to do. Failing that merge would fail the
    // gate for a reason the merge did not cause.
    const dir = scratch()
    writeFileSync(join(dir, 'CORE.md'), lane(['| T001-CORE-8Y0TP | one | todo | - | - | - |']))
    writeFileSync(
      join(dir, 'reserved.json'),
      JSON.stringify({
        reservations: [
          { id: 'T052-PAY-EJ2DK', lane: 'PAY', owner: '', at: '2026-12-20', seq: 5, state: 'held' },
          { id: 'T053-PAY-2K9VD', lane: 'PAY', owner: '', at: '2026-12-20', seq: 5, state: 'held' },
        ],
      }),
    )
    const problems = readStore({ dir }).problems
    expect(problems.map((problem) => problem.code)).toContain('duplicate-seq')
    expect(problems.filter(isError)).toEqual([])
  })

  it('refuses an allocation dated with a day that does not exist', () => {
    expect(() => reserve([], ['T052-PAY-EJ2DK'], { at: '2026-02-30' })).toThrow(/not a real/)
  })
})

describe('a link is an edge, so it has to land', () => {
  it('warns about a row that links a key no lane file lists', () => {
    const report = validateStore([
      { lane: 'CORE', text: lane(['| T001-CORE-8Y0TP | one | blocked | - | - | T999-CORE-AAAAA |']) },
    ])
    const dangling = report.problems.filter((problem) => problem.code === 'dangling-link')
    expect(dangling).toHaveLength(1)
    expect(dangling[0]?.severity).toBe('warning')
    expect(dangling[0]?.message).toMatch(/T999-CORE-AAAAA/)
  })

  it('accepts a link that lands, including one that drops the nonce', () => {
    const report = validateStore([
      {
        lane: 'CORE',
        text: lane([
          '| T001-CORE-8Y0TP | one | blocked | - | - | T002-CORE-QWERT |',
          '| T002-CORE-QWERT | two | todo | - | - | T001-CORE |',
        ]),
      },
    ])
    expect(report.problems.map((problem) => problem.code)).not.toContain('dangling-link')
  })

  it('leaves a sibling repo key alone, because it is a reference and not a claim', () => {
    const report = validateStore([
      { lane: 'CORE', text: lane(['| T001-CORE-8Y0TP | one | blocked | - | - | vant:T009-PAY-11111 |']) },
    ])
    expect(report.problems.map((problem) => problem.code)).not.toContain('dangling-link')
  })
})

describe('what a cell cannot hold', () => {
  it('reads a lane file a Windows editor stamped with a byte-order mark', () => {
    const text = '\uFEFF' + lane(['| T001-CORE-8Y0TP | one | todo | - | - | - |'])
    const parsed = parseLane('CORE', text)
    expect(parsed.problems).toEqual([])
    expect(parsed.tasks).toHaveLength(1)
  })

  it('refuses an owner of "-", which reads back as nobody', () => {
    expect(() => addTask([], { lane: 'CORE', title: 'one', owner: '-', existing: [] })).toThrow(/cannot be "-"/)
    const held = addTask([], { lane: 'CORE', title: 'one', existing: [] })
    expect(() => claimTask(held.tasks, held.task.id, '-')).toThrow(/cannot be "-"/)
    // An unowned row is still written the way it always was.
    expect(addTask([], { lane: 'CORE', title: 'one', existing: [] }).task.owner).toBe('')
  })

  it('refuses a log heading that is two lines', () => {
    expect(() => appendLog(null, '2026-12-20', { heading: 'one\ntwo', body: 'prose' })).toThrow(/one line/)
  })
})

describe('a session log becomes a store', () => {
  const sessionLog = (dir: string): string => {
    const source = join(dir, 'TASKS.md')
    writeFileSync(
      source,
      [
        '# Tasks',
        '',
        'The rolling work log. Every session appends a dated entry.',
        '',
        '## Initial stamp',
        '',
        '- Stamped from the shell.',
        '',
        '## 2026-12-30 - Round 6',
        '',
        '- Found the installed CLI was a silent no-op.',
        '',
      ].join('\n'),
    )
    return source
  }

  // Every repo in this family keeps a session log, not a table. Refusing it
  // meant the prose had to be copied by hand, which is how history gets lost.
  it('carries the prose and opens the lane the adopter names', () => {
    const dir = scratch()
    const source = sessionLog(dir)
    const out = join(dir, 'tasks')
    expect(main(['migrate', source, '--out', out, '--date', '2026-12-30', '--lane', 'BRIDGE'])).toBe(0)
    expect(readFileSync(join(out, 'BRIDGE.md'), 'utf8')).toContain('| id | title | status |')
    const log = readFileSync(join(out, 'log', '2026-12-30.md'), 'utf8')
    expect(log).toContain('## 2026-12-30 - Round 6')
    expect(log).toContain('silent no-op')
    expect(log).toContain('## Initial stamp')
    expect(main(['check', '--dir', out, '--strict'])).toBe(0)
  })

  // memstruct opens with the paragraph that says what the file is for, before
  // any heading. Reading only inside sections dropped it without a word.
  it('keeps the prose that sits before the first heading', () => {
    const dir = scratch()
    const source = join(dir, 'TASKS.md')
    writeFileSync(
      source,
      '# labs/TASKS.md - memstruct\n\n**2026-11-03 - the gate earned its teeth.** It had stopped biting.\n\n## 2026-12-30 - Round 6\n\n- Something shipped.\n',
    )
    expect(main(['migrate', source, '--out', join(dir, 'tasks'), '--date', '2026-12-20', '--lane', 'MEM'])).toBe(0)
    const log = readFileSync(join(dir, 'tasks', 'log', '2026-12-20.md'), 'utf8')
    expect(log).toContain('the gate earned its teeth')
    expect(log).toContain('It had stopped biting')
    // The file's own H1 is not prose; the log brings its own.
    expect(log).not.toContain('labs/TASKS.md - memstruct')
  })

  it('refuses without --lane and names the flag that would carry it', () => {
    const dir = scratch()
    const source = sessionLog(dir)
    const errors: string[] = []
    const error = console.error
    console.error = (...args: unknown[]) => void errors.push(args.join(' '))
    try {
      expect(cliMain(['migrate', source, '--out', join(dir, 'tasks'), '--date', '2026-12-30'])).toBe(1)
    } finally {
      console.error = error
    }
    expect(errors.join('\n')).toContain('--lane')
  })

  it('refuses a lane name that is not one', () => {
    const dir = scratch()
    const source = sessionLog(dir)
    expect(main(['migrate', source, '--out', join(dir, 'tasks'), '--date', '2026-12-30', '--lane', 'not a lane'])).toBe(2)
  })
})

describe('the board as a queue', () => {
  const store = (dir: string): string => {
    const at = join(dir, 'tasks')
    mkdirSync(at, { recursive: true })
    writeFileSync(
      join(at, 'LIB.md'),
      [
        '# LIB',
        '',
        '| id | title | status | owner | created | updated | links | blocked_by |',
        '| --- | --- | --- | --- | --- | --- | --- | --- |',
        '| T001-LIB-11111 | first | todo | - | 2026-12-20 | 2026-12-20 | - | - |',
        '| T002-LIB-22222 | waits | todo | - | 2026-12-20 | 2026-12-20 | - | T001-LIB-11111 |',
        '| T003-LIB-33333 | outside | todo | - | 2026-12-20 | 2026-12-20 | - | vant:T009-PAY-11111 |',
        '',
      ].join('\n'),
    )
    return at
  }

  it('claims the first row under the lock, and only once', () => {
    const dir = scratch()
    const at = store(dir)
    expect(main(['next', at, '--claim', 'runner-1'])).toBe(0)
    const lane = readFileSync(join(at, 'LIB.md'), 'utf8')
    expect(lane).toMatch(/T001-LIB-11111 \| first \| in progress \| runner-1/)
    expect(main(['next', at, '--claim', 'runner-2'])).toBe(1)
    expect(readFileSync(join(at, 'LIB.md'), 'utf8')).not.toContain('runner-2')
  })

  it('says nothing is claimable rather than claiming a row that is waiting', () => {
    const dir = scratch()
    const at = store(dir)
    writeFileSync(join(at, 'LIB.md'), readFileSync(join(at, 'LIB.md'), 'utf8').replace('| todo | - |', '| in progress | runner-1 |'))
    expect(main(['next', at, '--claim', 'runner-2'])).toBe(1)
  })

  // A runner that dies after claiming leaves a row nobody is progressing. The
  // queue has to be able to take it back, or the row is lost to every later run.
  it('puts an abandoned row back in the queue, and only with todo', () => {
    const dir = scratch()
    const at = store(dir)
    expect(main(['next', at, '--claim', 'runner-1'])).toBe(0)
    expect(main(['release', 'T001-LIB-11111', '--status', 'todo', '--dir', at])).toBe(0)
    const lane = readFileSync(join(at, 'LIB.md'), 'utf8')
    expect(lane).toMatch(/T001-LIB-11111 \| first \| todo \| -/)
    expect(main(['next', at, '--claim', 'runner-2'])).toBe(0)
    expect(readFileSync(join(at, 'LIB.md'), 'utf8')).toMatch(/runner-2/)
  })

  it('refuses a release that would rewrite the status to anything but todo', () => {
    const dir = scratch()
    store(dir)
    expect(main(['release', 'T001-LIB-11111', '--status', 'done', '--dir', join(dir, 'tasks')])).toBe(2)
  })

  it('accepts a sibling store key as a blocker and still refuses an issue number', () => {
    const dir = scratch()
    const at = store(dir)
    const errors: string[] = []
    const error = console.error
    console.error = (...args: unknown[]) => void errors.push(args.join(' '))
    try {
      expect(cliMain(['check', '--dir', at])).toBe(0)
    } finally {
      console.error = error
    }
    expect(errors.join('\n')).not.toContain('bad-blocked-by')
    writeFileSync(join(at, 'LIB.md'), readFileSync(join(at, 'LIB.md'), 'utf8').replace('vant:T009-PAY-11111', '#25'))
    expect(main(['check', '--dir', at])).toBe(1)
  })
})

describe('a journal a runner can replay', () => {
  const out = (argv: string[]): string => {
    const lines: string[] = []
    const log = console.log
    console.log = (...args: unknown[]) => void lines.push(args.join(' '))
    try {
      expect(cliMain(argv)).toBe(0)
    } finally {
      console.log = log
    }
    return lines.join('\n')
  }

  const store = (dir: string): string => {
    const at = join(dir, 'tasks')
    mkdirSync(at, { recursive: true })
    writeFileSync(
      join(at, 'PAY.md'),
      [
        '# PAY',
        '',
        '| id | title | status | owner | updated | links |',
        '| --- | --- | --- | --- | --- | --- |',
        '| T001-PAY-11111 | first | todo | - | 2026-12-20 | - |',
        '',
      ].join('\n'),
    )
    return at
  }

  it('records what the board did, in order, with sequence numbers', () => {
    const dir = scratch()
    const at = store(dir)
    const journal = join(dir, 'events.jsonl')
    out(['add', '--dir', at, '--lane', 'PAY', '--title', 'second', '--key', 'T002-PAY-22222', '--journal', journal])
    out(['claim', 'T001-PAY-11111', '--owner', 'runner-1', '--dir', at, '--journal', journal])
    out(['close', 'T001-PAY-11111', '--dir', at, '--journal', journal])
    const events = readFileSync(journal, 'utf8').trim().split('\n').map((line) => JSON.parse(line))
    expect(events.map((event) => [event.seq, event.type])).toEqual([
      [1, 'task.added'],
      [2, 'task.claimed'],
      [3, 'task.closed'],
    ])
    expect(events[2].data).toMatchObject({ id: 'T001-PAY-11111', status: 'done', owner: 'runner-1' })
  })

  // The point of a journal rather than a poll: a reader resumes where it stopped
  // and gets what happened since, including the events it missed while down.
  it('replays from a checkpoint, so a reader that was down catches up', () => {
    const dir = scratch()
    const at = store(dir)
    const journalPath = join(dir, 'events.jsonl')
    out(['claim', 'T001-PAY-11111', '--owner', 'runner-1', '--dir', at, '--journal', journalPath])
    const journal = createJournal({ path: journalPath })
    const checkpoint = journal.lastSeq()
    journal.close()
    out(['close', 'T001-PAY-11111', '--dir', at, '--journal', journalPath])
    out(['log', '--dir', at, '--title', 'shipped', '--body', 'one line', '--journal', journalPath])
    const resumed = createJournal({ path: journalPath })
    const { events } = resumed.read({ from: checkpoint + 1 })
    resumed.close()
    expect(events.map((event) => event.type)).toEqual(['task.closed', 'log.appended'])
  })

  it('writes no journal unless asked', () => {
    const dir = scratch()
    const at = store(dir)
    out(['claim', 'T001-PAY-11111', '--owner', 'runner-1', '--dir', at])
    expect(readdirSync(dir).filter((name) => name.endsWith('.jsonl'))).toEqual([])
  })

  it('prints the row it just wrote when asked for json', () => {
    const dir = scratch()
    const at = store(dir)
    const added = JSON.parse(out(['add', '--dir', at, '--lane', 'PAY', '--title', 'second', '--key', 'T002-PAY-22222', '--json']))
    expect(added).toMatchObject({ id: 'T002-PAY-22222', lane: 'PAY', status: 'todo' })
    const claimed = JSON.parse(out(['claim', 'T002-PAY-22222', '--owner', 'runner-1', '--dir', at, '--json']))
    expect(claimed).toMatchObject({ id: 'T002-PAY-22222', status: 'in progress', owner: 'runner-1' })
  })
})

describe('the index counts what the lanes hold', () => {
  const lane = (rows: string[]): string =>
    ['# PAY', '', '| id | title | status | owner | updated | links |', '| --- | --- | --- | --- | --- | --- |', ...rows, ''].join('\n')
  const row = (id: string, status: string): string => `| ${id} | a task | ${status} | - | 2026-12-20 | - |`
  const index = (rows: string[]): string => {
    const report = validateStore([{ lane: 'PAY', text: lane(rows) }])
    return renderIndex(report, ['PAY'])
  }

  it('leaves cancelled out of the header when no lane has one, so no store churns', () => {
    const text = index([row('T001-PAY-11111', 'todo')])
    expect(text).toContain('| lane | todo | in progress | blocked | done | open |')
    expect(text).not.toContain('cancelled')
  })

  // Before this, a lane of abandoned rows summed to zero in every column and
  // read as an empty lane.
  it('gives cancelled a column once a lane has one', () => {
    const text = index([row('T001-PAY-11111', 'cancelled'), row('T002-PAY-22222', 'todo')])
    expect(text).toContain('| lane | todo | in progress | blocked | done | cancelled | open |')
    expect(text).toContain('| PAY | 1 | 0 | 0 | 0 | 1 | 1 |')
  })
})

describe('a flag that needs a value says so', () => {
  const store = (dir: string): string => {
    const at = join(dir, 'tasks')
    mkdirSync(at, { recursive: true })
    writeFileSync(
      join(at, 'PAY.md'),
      [
        '# PAY',
        '',
        '| id | title | status | owner | updated | links |',
        '| --- | --- | --- | --- | --- | --- |',
        '| T001-PAY-11111 | first | todo | - | 2026-12-20 | - |',
        '',
      ].join('\n'),
    )
    return at
  }

  // `--claim` with nothing after it arrived as the string "true", so a runner
  // could take a row for an owner named `true` and never match it again.
  it('refuses --claim with no value instead of claiming for an owner named true', () => {
    const at = store(scratch())
    expect(main(['next', at, '--claim'])).toBe(2)
    expect(main(['next', at, '--claim', ''])).toBe(2)
    expect(readFileSync(join(at, 'PAY.md'), 'utf8')).toContain('| todo | - |')
  })

  it('refuses an empty owner on claim', () => {
    const at = store(scratch())
    expect(main(['claim', 'T001-PAY-11111', '--owner', '', '--dir', at])).toBe(2)
  })

  // An empty value is a value: `set --owner ""` means nobody owns it, which is
  // what release does, not an owner called `true`.
  it('reads an empty value as empty, not as true', () => {
    const dir = scratch()
    const at = store(dir)
    expect(main(['claim', 'T001-PAY-11111', '--owner', 'runner-1', '--dir', at])).toBe(0)
    expect(main(['set', 'T001-PAY-11111', '--owner', '', '--dir', at])).toBe(0)
    expect(readFileSync(join(at, 'PAY.md'), 'utf8')).toContain('| in progress | - |')
  })

  it('keeps the flags that are true by presence working', () => {
    const dir = scratch()
    const at = store(dir)
    expect(main(['next', at, '--json'])).toBe(0)
    expect(main(['claim', 'T001-PAY-11111', '--owner', 'runner-1', '--force', '--dir', at])).toBe(0)
  })

  // The lane is written before the event on purpose, so a journal that cannot be
  // written fails the command and leaves the row on disk for the next reader.
  it('names the journal it cannot write, and leaves the row written', () => {
    const dir = scratch()
    const at = store(dir)
    expect(main(['claim', 'T001-PAY-11111', '--owner', 'runner-1', '--dir', at, '--journal', join(dir, 'missing', 'events.jsonl')])).toBe(2)
    expect(readFileSync(join(at, 'PAY.md'), 'utf8')).toContain('| in progress | runner-1 |')
  })
})
