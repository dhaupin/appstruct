#!/usr/bin/env node
/**
 * creadev-tasks - the store from a shell.
 *
 *   creadev-tasks check  [dir] [--strict] [--reports <dir>]
 *   creadev-tasks list   [dir] [--status s] [--lane L] [--owner who] [--json]
 *   creadev-tasks add    --lane PAY --title "..." [--key T052-PAY-EJ2DK]
 *                        [--status todo] [--owner x] [--link #12 ...]
 *                        [--date YYYY-MM-DD | --wall "<stamp>"]
 *   creadev-tasks claim  <KEY> --owner x [--force]
 *   creadev-tasks release <KEY>
 *   creadev-tasks close  <KEY> [--link ...] [--date ...]
 *   creadev-tasks set    <KEY> [--status ...] [--owner ...] [--title ...] [--link ...]
 *   creadev-tasks log    [dir] --title "..." (--body "..." | --file <path> | --stdin)
 *                        [--date YYYY-MM-DD | --wall "<stamp>"]
 *   creadev-tasks mint   --lane PAY -n 2 [--owner x]  allocate and record the keys
 *   creadev-tasks show   T0Q7X           resolve a key or a unique prefix
 *   creadev-tasks fmt    [dir]           rewrite every lane file and the README
 *   creadev-tasks index  [dir]           rewrite the store's README only
 *   creadev-tasks migrate <file> --out <dir> --date YYYY-MM-DD
 *   creadev-tasks --version              print the package version
 *
 * Exit codes: 0 clean, 1 problems found, 2 the command was wrong.
 *
 * Two rules hold for every command that writes:
 *
 * - It takes `<dir>/.lock` first. Four agents in one checkout is the case this
 *   package exists for, and two `add`s that read the same rows both wrote the
 *   file, so one row vanished with exit 0. The lock is a directory, which is
 *   atomic on every filesystem `mkdir` is.
 * - It writes through a temp file and renames. A crash mid-write leaves the old
 *   file, never half a row.
 */

import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

import { createJournal } from '@creadev.org/event'


import { dayOf } from './day.js'
import { LANE_RE, mintKeys, mintSlotKeys, parseIdConfig, parseKey, scanKeys, type IdConfig, type IdFamily } from './key.js'
import { migrateLegacy, migrationFiles } from './migrate.js'
import { isArchived } from './reports.js'
import { nextTasks } from './next.js'
import { addTask, appendLog, claimTask, releaseTask, type LogEntry, updateTask } from './mutate.js'
import { readStore } from './read.js'
import { RESERVED_FILE, formatReserved, releaseReservation, reserve, reservedKeys } from './reserved.js'
import { detectShape, formatLane, isError, parseLane, toV2, type LaneShape, type Problem, type Task, type TaskStatus } from './store.js'
import { renderTres, staleTres } from './export.js'
import { renderRecords } from './records.js'
import { renderIndex, validateIndex, validateReports, validateReservations } from './validate.js'

/** Kept beside the package version by a test, so the two cannot drift. */
export const VERSION = '0.5.1'

interface Args {
  command: string
  positional: string[]
  flags: Record<string, string>
}

/**
 * Every flag a command accepts. An unknown flag is an error, not a shrug: `add
 * --ownr openhands` used to write a row with no owner and say nothing, and the
 * row then read as unclaimed work somebody else could take.
 */
const FLAGS: Record<string, string[]> = {
  check: ['dir', 'json', 'strict', 'reports', 'wall'],
  list: ['dir', 'json', 'status', 'lane', 'owner'],
  next: ['dir', 'json', 'lane', 'limit', 'claim', 'date', 'wall', 'journal'],
  show: ['dir'],
  add: ['dir', 'lane', 'title', 'status', 'owner', 'link', 'date', 'wall', 'key', 'journal', 'json'],
  set: ['dir', 'status', 'owner', 'title', 'link', 'blocked-by', 'date', 'wall', 'journal', 'json'],
  close: ['dir', 'link', 'date', 'wall', 'journal', 'json'],
  claim: ['dir', 'owner', 'force', 'date', 'wall', 'journal', 'json'],
  release: ['dir', 'date', 'wall', 'status', 'journal', 'json'],
  log: ['dir', 'title', 'body', 'file', 'stdin', 'date', 'wall', 'journal'],
  fmt: ['dir'],
  mint: ['dir', 'lane', 'n', 'count', 'family', 'mode', 'scan', 'owner', 'date', 'wall'],
  index: ['dir'],
  upgrade: ['dir', 'to', 'date', 'wall'],
  export: ['dir', 'tres', 'records', 'scope', 'check'],
  migrate: ['out', 'date', 'wall', 'lane'],
  help: [],
}

/**
 * The flags that are true by presence. Everything else takes a value, and a
 * missing one is an error: `--claim` with nothing after it used to arrive as the
 * string "true", so `next --claim ""` claimed a row for an owner named `true`
 * and `set --owner ""` wrote one. An empty value is a value, and a flag that
 * needs one has to say so.
 */
const BOOLEAN_FLAGS = new Set(['json', 'force', 'strict', 'stdin', 'check'])

function parseArgs(argv: string[]): Args {
  const [command = 'check', ...rest] = argv
  const positional: string[] = []
  const flags: Record<string, string> = {}
  const seen = new Set<string>()
  // A flag takes one value, and `--link a --link b` used to keep only `b` while
  // exiting 0: the caller asked for two rows and got one, with no word about
  // it. Links accumulate across calls instead (`set` merges them), so a repeat
  // is refused rather than resolved.
  const put = (name: string, value: string): void => {
    if (seen.has(name)) throw new Error(`--${name} was given twice; it takes one value`)
    seen.add(name)
    flags[name] = value
  }
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i]
    if (arg.startsWith('--')) {
      const [name, inline] = arg.slice(2).split('=')
      if (inline !== undefined) put(name, inline)
      else if (rest[i + 1] !== undefined && !rest[i + 1].startsWith('-')) put(name, rest[++i])
      else if (BOOLEAN_FLAGS.has(name)) put(name, 'true')
      else throw new Error(`--${name} needs a value`)
    } else if (arg.startsWith('-') && arg.length === 2) {
      const name = arg.slice(1)
      if (rest[i + 1] !== undefined && !rest[i + 1].startsWith('-')) put(name, rest[++i])
      else if (BOOLEAN_FLAGS.has(name)) put(name, 'true')
      else throw new Error(`-${name} needs a value`)
    } else {
      positional.push(arg)
    }
  }
  return { command, positional, flags }
}

/**
 * `labs/tasks/tasks.config.json` - one optional file, read by every command that
 * mints. Absent means the team profile: a serial counter and a nonce, which is
 * what every store predates a profile and is what `solo` upgrades from, so no
 * repo has to add the file to keep working.
 */
export function readIdConfig(dir: string): IdConfig {
  const path = join(dir, 'tasks.config.json')
  if (!existsSync(path)) return { family: 'serial', accepts: ['serial'], epoch: '2026-01-01', numbers: 'global', tags: [] }
  return parseIdConfig(JSON.parse(readFileSync(path, 'utf8')), path)
}

const sleepSync = (ms: number): void => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

/**
 * Run `fn` holding `<dir>/.lock`.
 *
 * A directory is the lock because `mkdir` is atomic and fails with `EEXIST` on
 * every filesystem this runs on. A lock older than 30 seconds is assumed to be
 * from a process that died: the longest thing a command does here is write one
 * file, so a lock that old is a crash, and stealing it beats hanging CI.
 */
export function withLock<T>(dir: string, fn: () => T, options: { waitMs?: number; staleMs?: number } = {}): T {
  const lock = join(dir, '.lock')
  const waitMs = options.waitMs ?? 10_000
  const staleMs = options.staleMs ?? 30_000
  const deadline = Date.now() + waitMs
  mkdirSync(dir, { recursive: true })
  for (;;) {
    try {
      mkdirSync(lock)
      break
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      try {
        if (Date.now() - statSync(lock).mtimeMs > staleMs) {
          rmSync(lock, { recursive: true, force: true })
          continue
        }
      } catch {
        continue
      }
      if (Date.now() > deadline) throw new Error(`another creadev-tasks run holds ${lock}; gave up after ${waitMs}ms`)
      sleepSync(25)
    }
  }
  try {
    return fn()
  } finally {
    rmSync(lock, { recursive: true, force: true })
  }
}

/** Write through a temp file and rename: a reader sees the old file or the new one. */
export function writeAtomic(path: string, text: string): void {
  const tmp = `${path}.tmp-${process.pid}-${Math.random().toString(32).slice(2, 8)}`
  try {
    const fd = openSync(tmp, 'w')
    try {
      writeFileSync(fd, text)
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
    renameSync(tmp, path)
  } catch (error) {
    rmSync(tmp, { force: true })
    throw error
  }
}

const formatProblem = (problem: Problem): string => `tasks: ${problem.where}: ${problem.message} [${problem.code}]`

function check(dir: string, flags: Record<string, string>): number {
  const store = readStore({ dir })
  // Reports live beside the store (`labs/reports` next to `labs/tasks`), not
  // beside the process: `check <dir>` from another directory used to grade no
  // reports at all, or grade somebody else's.
  const reportsDir = flags.reports ?? join(dirname(dir), 'reports')
  // A receipt under a declared archive is history: the store says so in
  // `tasks.config.json`, so it is counted and not read. The default is no
  // archive, which grades every receipt exactly as before.
  const archive = store.reports.archive.map((value) => resolve(dir, value))
  // The receipts directory is read as a tree, not as one flat listing: a receipt
  // filed in `reports/2026-12/` used to be invisible to the gate, which is the
  // same silence this check exists to break.
  const receipts = existsSync(reportsDir)
    ? readdirSync(reportsDir, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
        .map((entry) => join(entry.parentPath, entry.name))
        .sort()
    : []
  const graded = receipts.filter((path) => !isArchived(path, archive))
  const archived = receipts.length - graded.length
  const reports = graded.map((path) => ({ where: path, text: readFileSync(path, 'utf8') }))
  const lanes = store.files.map((file) => file.lane).sort()
  const readme = join(dir, 'README.md')
  const index = validateIndex(store.report, lanes, existsSync(readme) ? readFileSync(readme, 'utf8') : null)
  let today: string | undefined
  try {
    today = dayOf(flags.wall)
  } catch {
    today = undefined
  }
  const problems = [
    ...store.problems,
    ...index,
    ...validateReports(reports, store.report.tasks, lanes),
    ...validateReservations(store.reservations, store.report.tasks, { today }),
  ]
  const errors = problems.filter(isError)
  const warnings = problems.filter((problem) => !isError(problem))
  const failing = flags.strict === 'true' ? problems : errors

  if (flags.json === 'true') {
    console.log(
      JSON.stringify(
        {
          tasks: store.report.tasks.length,
          counts: store.report.counts,
          problems,
          errors: errors.length,
          warnings: warnings.length,
          reports: { graded: graded.length, archived },
        },
        null,
        2,
      ),
    )
  } else {
    for (const problem of problems) console.error(formatProblem(problem))
    const open = store.report.tasks.filter((task) => task.status !== 'done').length
    const verdict = failing.length ? 'FAIL' : 'PASS'
    const note = warnings.length ? `, ${warnings.length} warning(s)` : ''
    const history = archived ? `, ${archived} receipt(s) archived` : ''
    console.log(`tasks: ${verdict} (${store.report.tasks.length} task(s), ${open} open, ${errors.length} error(s)${note}${history})`)
  }
  return failing.length ? 1 : 0
}

/** Every key the store already knows: rows, allocations, and any file passed in. */
function knownKeys(dir: string, extra: string[] = []): Set<string> {
  const store = readStore({ dir })
  const existing = new Set([...store.report.tasks.map((task) => task.id), ...reservedKeys(store.reservations)])
  for (const path of extra) {
    for (const key of scanKeys(readFileSync(path, 'utf8'))) existing.add(key)
  }
  return existing
}

function mint(lane: string | undefined, count: number, dir: string, extra: string[], flags: Record<string, string>): number {
  if (!lane) {
    console.error('tasks: --lane is required')
    return 2
  }
  try {
    const config = readIdConfig(dir)
    const flagFamily = flags.family as IdFamily | undefined
    const flagMode = flags.mode as 'serial' | 'diff' | undefined
    if (flagFamily && flagMode) throw new Error('--family and --mode are the same knob under two names; pass one')
    const family: IdFamily = flagFamily ?? (flagMode === 'diff' ? 'slot' : flagMode === 'serial' ? 'serial' : config.family)
    const at = today(flags)
    // Read, mint and reserve under one lock: a mint that prints a key and records
    // nothing is the race this whole file is about.
    const keys = withLock(dir, () => {
      const existing = knownKeys(dir, extra)
      const minted =
        family === 'slot'
          ? mintSlotKeys(lane, existing, { count, epoch: config.epoch })
          : mintKeys(lane, existing, { count, numbers: config.numbers, family })
      const store = readStore({ dir })
      writeAtomic(join(dir, RESERVED_FILE), formatReserved(reserve(store.reservations, minted, { owner: flags.owner ?? '', at })))
      return minted
    })
    for (const key of keys) console.log(key)
    return 0
  } catch (error) {
    return refuse('mint', error)
  }
}

/**
 * Resolve a key or a unique prefix to one row. Diff keys are long, so the
 * shortcut that matters is the one git already taught everyone: type a prefix,
 * get one answer or an error that names the candidates.
 */
function show(dir: string, prefix: string | undefined): number {
  if (!prefix) {
    console.error('tasks: show needs a key or a prefix, e.g. T0Q7X')
    return 2
  }
  const wanted = prefix.trim().toUpperCase()
  const store = readStore({ dir })
  const matches = store.report.tasks.filter((task) => task.id.toUpperCase().startsWith(wanted))
  if (matches.length === 0) {
    console.error(`tasks: no task starts with "${prefix}"`)
    return 1
  }
  if (matches.length > 1) {
    console.error(`tasks: "${prefix}" matches ${matches.length} tasks: ${matches.map((task) => task.id).join(', ')}`)
    return 1
  }
  const task = matches[0]
  const refs = task.links.length ? ` ${task.links.join(' ')}` : ''
  console.log(`${task.id}  ${task.status}${task.owner ? ` (${task.owner})` : ''}  ${task.title}${refs}`)
  return 0
}

function index(dir: string): number {
  const store = readStore({ dir })
  for (const problem of store.problems) console.error(formatProblem(problem))
  const lanes = store.files.map((file) => file.lane).sort()
  writeAtomic(join(dir, 'README.md'), renderIndex(store.report, lanes))
  console.log(`tasks: index written for ${lanes.length} lane(s)`)
  return store.problems.filter(isError).length ? 1 : 0
}

function migrate(source: string, out: string, date: string, open: string | undefined): number {
  const text = readFileSync(source, 'utf8')
  const migration = migrateLegacy(text, date)
  for (const problem of migration.problems) console.error(`tasks: ${source}: ${problem}`)

  if (migration.refusal !== null && !open) {
    console.error(`tasks: migrate: ${source}: ${migration.refusal}`)
    console.error('tasks: migrate: pass --lane <LANE> to carry the prose and open that lane for the open work')
    return 1
  }

  // Every other repo in this family keeps a session log, not a table: prose is
  // all it has. `--lane` is how that history comes across without a hand copy -
  // the sections land in log/<date>.md and the named lane starts empty, which is
  // a store the gate can read.
  const lanes = { ...migration.lanes }
  if (open) {
    if (!LANE_RE.test(open)) {
      console.error(`tasks: migrate: "${open}" is not a lane name (LIB, PAY, BRIDGE)`)
      return 2
    }
    lanes[open] = lanes[open] ?? []
  }

  // The prose moves into `log/`, one level below the notebook, so its relative
  // links are re-expressed against the directory they will live in.
  const files = migrationFiles({ ...migration, lanes }, { source, out })
  const rebased = resolve(dirname(source)) !== resolve(join(out, 'log'))
  for (const file of files) {
    const target = join(out, file.path)
    mkdirSync(dirname(target), { recursive: true })
    writeAtomic(target, file.text)
    console.log(`tasks: wrote ${target}`)
  }
  console.log(
    `tasks: migrated ${Object.keys(lanes).length} lane(s), ${migration.logs.length} log entr(ies) from ${source}`,
  )
  if (rebased) console.log(`tasks: relative links in the carried prose were re-expressed for ${join(out, 'log')}`)
  // A store whose very first `check` already warns is a store an adopter closes.
  // The index is generated, so migration writes it and the result is a directory
  // that passes `check --strict` with nothing else run.
  return index(out)
}

/** `--date` is a literal day (a backfill); otherwise the day comes from the stamp. */
const today = (flags: Record<string, string>): string => flags.date ?? dayOf(flags.wall)

/** The rows of one lane, or none when the file does not exist yet. */
// A key carries its lane, so every verb that acts on an existing row knows the
// file to read. When that file is not there the row is usually fine and the
// directory is not - the user ran the command one level up. Saying "no task
// T0FZVZ-LIB-51D67 in LIB.md" sends them hunting for a row that is right where
// they left it. `add` is exempt: it is how a lane comes to exist.
function requireLane(dir: string, lane: string): Task[] {
  if (!existsSync(join(dir, `${lane}.md`))) {
    throw new Error(`no store at ${resolve(dir)}: ${lane}.md is not there (check --dir)`)
  }
  return laneTasks(dir, lane)
}

/**
 * The lane tags the store declares (`tasks.config.json` -> `id.tags`), so a
 * single-lane read applies the same `wrong-lane` rule the store's check does.
 */
function laneTags(dir: string): string[] {
  const path = join(dir, 'tasks.config.json')
  if (!existsSync(path)) return []
  try {
    return parseIdConfig(JSON.parse(readFileSync(path, 'utf8')), `${dir}/tasks.config.json`).tags
  } catch {
    // A broken config is `check`'s complaint to make, not a reader's: falling
    // back to no tags can only refuse a row, never accept one.
    return []
  }
}

function laneTasks(dir: string, lane: string): Task[] {
  const path = join(dir, `${lane}.md`)
  if (!existsSync(path)) return []
  const parsed = parseLane(lane, readFileSync(path, 'utf8'), `${dir}/${lane}.md`, laneTags(dir))
  if (parsed.problems.length) {
    const [problem] = parsed.problems
    throw new Error(`${problem.where}: ${problem.message} [${problem.code}]`)
  }
  return parsed.tasks
}

/**
 * Which column set a lane is written in: the one it already uses, else the one
 * the store uses, else v1. A writer that guesses per call would flip a v2 store
 * back to v1 on the first edit, and the diff would look like a migration.
 */
function laneShape(dir: string, lane: string): LaneShape {
  const path = join(dir, `${lane}.md`)
  if (existsSync(path)) return detectShape(readFileSync(path, 'utf8'))
  if (!existsSync(dir)) return 'v1'
  const other = readdirSync(dir).find((file) => file.endsWith('.md') && file !== 'README.md')
  return other ? detectShape(readFileSync(join(dir, other), 'utf8')) : 'v1'
}

/**
 * Write a lane only if the bytes read back clean.
 *
 * `add` used to write `TNaN-CORE-XXXXX` and exit 0; `check` then refused the
 * file the same command had just written, and every later edit to that lane
 * failed until a person opened it. A writer that validates its own output costs
 * one parse and removes that whole class.
 */
function writeLane(dir: string, lane: string, tasks: Task[]): void {
  mkdirSync(dir, { recursive: true })
  const text = formatLane(lane, tasks, laneShape(dir, lane))
  const parsed = parseLane(lane, text, `${dir}/${lane}.md`, laneTags(dir))
  if (parsed.problems.length) {
    throw new Error(`refusing to write a lane check would reject: ${parsed.problems[0].message} [${parsed.problems[0].code}]`)
  }
  writeAtomic(join(dir, `${lane}.md`), text)
  refreshIndex(dir)
}

/**
 * Keep the generated index in step with the rows.
 *
 * The index counts what is in the lanes, so a write that leaves it alone makes
 * the store fail its own gate until someone runs `index`: a runner that adds a
 * row and gates CI on `check --strict` gets red for a file it did not touch.
 */
function refreshIndex(dir: string): void {
  const store = readStore({ dir })
  const lanes = store.files.map((file) => file.lane).sort()
  const text = renderIndex(store.report, lanes)
  const readme = join(dir, 'README.md')
  if (existsSync(readme) && readFileSync(readme, 'utf8') === text) return
  writeAtomic(readme, text)
}

/**
 * An append-only record of what the board did, for a runner that would rather
 * replay than poll. Opt-in: the store is still a directory of files, and a
 * repo that does not pass `--journal` writes nothing extra.
 *
 * The lane is written first, deliberately. A row on disk with no event is a row
 * `check` still sees; an event for a row nobody wrote is a reader's phantom.
 * If the append throws, the command fails loudly rather than pretending the
 * journal kept up.
 */
function record(flags: Record<string, string>, type: string, data: Record<string, unknown>): void {
  if (!flags.journal) return
  const journal = (() => {
    try {
      return createJournal({ path: flags.journal })
    } catch (error) {
      throw new Error(`--journal ${flags.journal}: ${(error as Error).message}`)
    }
  })()
  try {
    journal.append(type, data)
  } finally {
    journal.close()
  }
}

/**
 * One row, two renderings: a line for a person reading a terminal, and the row
 * itself for a program that just wrote it and needs the result back. A runner
 * that has to parse `T052-PAY-EJ2DK in progress runner-1` is a parser waiting to
 * break on the next change to that line.
 */
function emit(flags: Record<string, string>, task: Task, line: string): void {
  console.log(flags.json === 'true' ? JSON.stringify(task, null, 2) : line)
}

const rowOf = (task: Task): Record<string, unknown> => ({
  id: task.id,
  lane: task.lane,
  title: task.title,
  status: task.status,
  owner: task.owner,
  links: task.links,
  blockedBy: task.blockedBy ?? [],
})

function refuse(command: string, error: unknown): number {
  console.error(`tasks: ${command ? `${command}: ` : ''}${(error as Error).message}`)
  return 2
}

/** Mark a key's reservation released once its row exists, so it is neither orphan nor reuse. */
function consumeReservation(dir: string, id: string): void {
  const store = readStore({ dir })
  if (!store.reservations.some((entry) => entry.id === id && entry.state === 'held')) return
  writeAtomic(join(dir, RESERVED_FILE), formatReserved(releaseReservation(store.reservations, id)))
}

function add(dir: string, flags: Record<string, string>, extra: string[]): number {
  const key = flags.key ? parseKey(flags.key) : null
  if (flags.key && !key) return refuse('add', new Error(`--key "${flags.key}" is not a task key`))
  const lane = (flags.lane ?? key?.lane ?? '').toUpperCase()
  if (!lane) return refuse('add', new Error('--lane is required'))
  try {
    return withLock(dir, () => {
      const tasks = laneTasks(dir, lane)
      const existing = knownKeys(dir)
      const config = readIdConfig(dir)
      const { task, tasks: next } = addTask(tasks, {
        lane,
        title: flags.title ?? '',
        status: flags.status as TaskStatus | undefined,
        owner: flags.owner,
        updated: today(flags),
        created: today(flags),
        links: [...(flags.link ? [flags.link] : []), ...extra],
        existing,
        taken: tasks.map((task) => task.id),
        id: { family: config.family, epoch: config.epoch, numbers: config.numbers },
        key: key?.id,
      })
      writeLane(dir, lane, next)
      consumeReservation(dir, task.id)
      record(flags, 'task.added', rowOf(task))
      emit(flags, task, task.id)
      return 0
    })
  } catch (error) {
    return refuse('add', error)
  }
}

function move(dir: string, id: string | undefined, flags: Record<string, string>, extra: string[], close: boolean): number {
  if (!id) return refuse('set', new Error('a task key is required, e.g. T052-PAY-EJ2DK'))
  const lane = parseKey(id)?.lane
  if (!lane) return refuse('set', new Error(`"${id}" is not a task key`))
  try {
    return withLock(dir, () => {
      const tasks = requireLane(dir, lane)
      const before = tasks.find((task) => task.id === id)
      if (!before) throw new Error(`no task ${id} in ${lane}.md`)
      const links = flags.link || extra.length
        ? [...new Set([...before.links, ...(flags.link ? [flags.link] : []), ...extra])]
        : undefined
      // `blocked_by` is a v2 column. On a v1 file the write had nowhere to land,
      // so the command printed the row - with the blocker in it - and the file
      // kept nothing: the dependency a caller recorded was gone on the next read.
      if (flags['blocked-by'] && detectShape(readFileSync(join(dir, `${lane}.md`), 'utf8')) !== 'v2') {
        throw new Error(
          `--blocked-by writes the blocked_by column, and ${lane}.md is a v1 file; run "creadev-tasks upgrade --to v2" first`,
        )
      }
      const blockedBy = flags['blocked-by']
        ? [...new Set([...(before.blockedBy ?? []), flags['blocked-by']])]
        : undefined
      const { task, tasks: next } = updateTask(tasks, id, {
        title: flags.title,
        status: close ? 'done' : (flags.status as TaskStatus | undefined),
        owner: flags.owner,
        updated: today(flags),
        links,
        blockedBy,
      })
      writeLane(dir, lane, next)
      record(flags, close ? 'task.closed' : 'task.changed', rowOf(task))
      emit(flags, task, `${task.id} ${task.status}${task.links.length ? ' ' + task.links.join(' ') : ''}`)
      return 0
    })
  } catch (error) {
    return refuse(close ? 'close' : 'set', error)
  }
}

/** Take a row, or say who has it. Refuses a second owner unless `--force`. */
function claim(dir: string, id: string | undefined, flags: Record<string, string>): number {
  if (!id) return refuse('claim', new Error('a task key is required, e.g. T052-PAY-EJ2DK'))
  const lane = parseKey(id)?.lane
  if (!lane) return refuse('claim', new Error(`"${id}" is not a task key`))
  if (flags.owner === undefined || flags.owner.trim() === '') return refuse('claim', new Error('--owner is required'))
  try {
    return withLock(dir, () => {
      const tasks = requireLane(dir, lane)
      const { task, tasks: next, previousOwner } = claimTask(tasks, id, flags.owner, {
        force: flags.force === 'true',
        updated: today(flags),
      })
      writeLane(dir, lane, next)
      record(flags, 'task.claimed', { ...rowOf(task), previousOwner: previousOwner ?? null })
      const took = previousOwner && previousOwner !== task.owner ? ` (took over from ${previousOwner})` : ''
      emit(flags, task, `${task.id} ${task.status} ${task.owner}${took}`)
      return 0
    })
  } catch (error) {
    return refuse('claim', error)
  }
}

function release(dir: string, id: string | undefined, flags: Record<string, string>): number {
  if (!id) return refuse('release', new Error('a task key is required, e.g. T052-PAY-EJ2DK'))
  const lane = parseKey(id)?.lane
  if (!lane) return refuse('release', new Error(`"${id}" is not a task key`))
  // A runner that dies after `claim` leaves a row in progress with no owner:
  // nobody is progressing it, and the queue will not hand it out again. Putting
  // it back is a separate act, so it is a flag rather than the default.
  if (flags.status !== undefined && flags.status !== 'todo') {
    return refuse('release', new Error(`--status takes todo, and "${flags.status}" is not it (use "set" for other statuses)`))
  }
  try {
    return withLock(dir, () => {
      const tasks = requireLane(dir, lane)
      const was = tasks.find((row) => row.id === id)!
      const released = releaseTask(tasks, id, { updated: today(flags) })
      const task = flags.status === 'todo' ? { ...released.task, status: 'todo' as TaskStatus } : released.task
      const next = released.tasks.map((row) => (row.id === task.id ? task : row))
      if (released.released || task.status !== was.status) {
        writeLane(dir, lane, next)
        record(flags, 'task.released', rowOf(task))
      }
      const did = released.released ? '' : ' (nobody held it)'
      emit(flags, task, `${task.id} ${task.status} unowned${did}`)
      return 0
    })
  } catch (error) {
    return refuse('release', error)
  }
}

function list(dir: string, flags: Record<string, string>): number {
  const store = readStore({ dir })
  const wanted = flags.status
  const lane = flags.lane?.toUpperCase()
  const owner = flags.owner
  const rows = store.report.tasks.filter(
    (task) => (!wanted || task.status === wanted) && (!lane || task.lane === lane) && (!owner || task.owner === owner),
  )
  if (flags.json === 'true') {
    console.log(JSON.stringify(rows, null, 2))
    return store.problems.filter(isError).length ? 1 : 0
  }
  for (const task of rows) {
    const refs = task.links.length ? ` ${task.links.join(' ')}` : ''
    const who = task.owner ? ` ${task.owner}` : ''
    console.log(`${task.id}  ${task.status.padEnd(11)}${who.padEnd(12)} ${task.title}${refs}`)
  }
  const open = rows.filter((task) => task.status !== 'done').length
  console.log(`tasks: ${rows.length} row(s), ${open} open`)
  return store.problems.filter(isError).length ? 1 : 0
}

/**
 * The queue view: rows a runner can start now, and rows that are waiting.
 *
 * `--claim owner` takes the first one under the same lock the `claim` verb uses,
 * so two runners polling at once cannot both get it.
 */
function nextUp(dir: string, flags: Record<string, string>): number {
  const store = readStore({ dir })
  const lane = flags.lane?.toUpperCase()
  const limit = flags.limit === undefined ? undefined : Number(flags.limit)
  if (limit !== undefined && (!Number.isInteger(limit) || limit < 0)) {
    return refuse('next', new Error(`--limit takes a whole number, and "${flags.limit}" is not one`))
  }
  if (flags.claim !== undefined && flags.claim.trim() === '') {
    return refuse('next', new Error('--claim needs an owner, e.g. --claim runner-1'))
  }
  if (!flags.claim) {
    const result = nextTasks(store.report.tasks, { lane, limit })
    if (flags.json === 'true') console.log(JSON.stringify(result, null, 2))
    else {
      for (const task of result.claimable) {
        console.log(`${task.id}  ${task.title}`)
      }
      console.log(`tasks: ${result.claimable.length} claimable, ${result.waiting.length} waiting on other rows`)
    }
    return store.problems.filter(isError).length ? 1 : 0
  }

  const first = nextTasks(store.report.tasks, { lane }).claimable[0]
  if (!first) {
    console.error('tasks: next: nothing is claimable')
    return 1
  }
  try {
    return withLock(dir, () => {
      const tasks = requireLane(dir, first.lane)
      const claimed = claimTask(tasks, first.id, flags.claim!, { updated: today(flags) })
      writeLane(dir, first.lane, claimed.tasks)
      record(flags, 'task.claimed', rowOf(claimed.task))
      emit(flags, claimed.task, `${claimed.task.id} ${claimed.task.status} ${claimed.task.owner}`)
      return 0
    })
  } catch (error) {
    return refuse('next', error)
  }
}

function log(dir: string, flags: Record<string, string>): number {
  const body = flags.stdin === 'true'
    ? readFileSync(0, 'utf8')
    : flags.file
      ? readFileSync(flags.file, 'utf8')
      : flags.body ?? ''
  try {
    return withLock(dir, () => {
      const date = today(flags)
      const path = join(dir, 'log', `${date}.md`)
      const entry: LogEntry = { heading: flags.title, body }
      const existing = existsSync(path) ? readFileSync(path, 'utf8') : null
      mkdirSync(dirname(path), { recursive: true })
      writeAtomic(path, appendLog(existing, date, entry))
      record(flags, 'log.appended', { date, title: entry.heading })
      console.log(`tasks: appended to ${path}`)
      return 0
    })
  } catch (error) {
    return refuse('log', error)
  }
}

/**
 * Write the tresridge view: one `.tres` record per row plus the declaration.
 *
 * `--check` compares instead of writing and exits 1 on any difference, so a
 * generated tree can be gated in CI rather than trusted - the alternative is a
 * copy nobody regenerates, which is the drift the reader seam exists to avoid.
 */
function exportTree(dir: string, flags: Record<string, string>): number {
  if (flags.records) return exportRecords(dir, flags)
  const out = flags.tres
  if (!out) return refuse('export', new Error('--tres <dir> or --records <file> is required'))
  if (resolve(out) === resolve(dir)) return refuse('export', new Error('--tres must not be the store itself'))
  const store = readStore({ dir })
  const errors = store.problems.filter(isError)
  if (errors.length) {
    for (const problem of errors) console.error(formatProblem(problem))
    console.error('tasks: export: refusing to export a store that does not pass check')
    return 1
  }
  const tree = renderTres(store.report.tasks)
  if (flags.check === 'true') {
    const stale = staleTres(tree, (relative) => {
      const path = join(out, relative)
      return existsSync(path) ? readFileSync(path, 'utf8') : null
    })
    for (const relative of stale.slice(0, 5)) console.error(`tasks: export: ${relative} is stale or missing`)
    if (stale.length) {
      console.error(`tasks: export: ${stale.length} file(s) differ; run creadev-tasks export --tres ${out}`)
      return 1
    }
    console.log(`tasks: export: ${tree.size - 1} record(s) match ${out}`)
    return 0
  }
  for (const [relative, text] of tree) {
    const path = join(out, relative)
    mkdirSync(dirname(path), { recursive: true })
    if (!existsSync(path) || readFileSync(path, 'utf8') !== text) writeAtomic(path, text)
  }
  console.log(`tasks: export wrote ${tree.size - 1} record(s) and the declaration to ${out}`)
  return 0
}

/**
 * Write the board as a memstruct store: one record per row, envelope in shared
 * facts, the row itself in the body.
 */
function exportRecords(dir: string, flags: Record<string, string>): number {
  const path = flags.records!
  if (resolve(path) === resolve(join(dir, 'records.json'))) {
    return refuse('export', new Error('--records must not be written into the store'))
  }
  const store = readStore({ dir })
  const errors = store.problems.filter(isError)
  if (errors.length) {
    for (const problem of errors) console.error(formatProblem(problem))
    console.error('tasks: export: refusing to export a store that does not pass check')
    return 1
  }
  const text = `${JSON.stringify(renderRecords(store.report.tasks, { scope: flags.scope }), null, 2)}\n`
  if (flags.check === 'true') {
    if (!existsSync(path) || readFileSync(path, 'utf8') !== text) {
      console.error(`tasks: export: ${path} is stale or missing; run creadev-tasks export --records ${path}`)
      return 1
    }
    console.log(`tasks: export: ${path} matches the board`)
    return 0
  }
  mkdirSync(dirname(resolve(path)), { recursive: true })
  writeAtomic(path, text)
  console.log(`tasks: export wrote ${store.report.tasks.length} record(s) to ${path}`)
  return 0
}

/**
 * Rewrite every lane file into v2, one file at a time, and refuse to touch a
 * file whose problems a rewrite cannot repair - a half-upgraded store is worse
 * than a v1 one, because the next reader has to guess which rule applies where.
 */
function upgrade(dir: string, flags: Record<string, string>): number {
  return withLock(dir, () => {
    const store = readStore({ dir })
    const lanes = store.files.map((file) => file.lane).sort()
    let changed = 0
    let rows = 0
    let missing = 0
    for (const file of store.files) {
      const result = toV2(file.lane, file.text, file.where ?? join(dir, `${file.lane}.md`))
      rows += result.rows
      missing += result.missingCreated
      if (result.text !== file.text) {
        writeAtomic(join(dir, `${file.lane}.md`), result.text)
        changed++
      }
    }
    if (existsSync(join(dir, 'README.md'))) writeAtomic(join(dir, 'README.md'), renderIndex(store.report, lanes))
    const dated = flags.date ? ` on ${flags.date}` : ''
    console.log(
      `tasks: upgrade wrote ${changed} file(s), ${rows} row(s)${dated}; ` +
        `${missing} row(s) have no created date and will export as approximate`,
    )
    return 0
  })
}

function fmt(dir: string): number {
  return withLock(dir, () => {
    const store = readStore({ dir })
    // Problems a rewrite repairs: order, and the index that summarises it.
    const FIXABLE = new Set(['row-order', 'stale-index'])
    const lanes = store.files.map((file) => file.lane).sort()
    const readme = join(dir, 'README.md')
    const index = validateIndex(store.report, lanes, existsSync(readme) ? readFileSync(readme, 'utf8') : null)
    const unfixable = [...store.problems, ...index].filter((problem) => isError(problem) && !FIXABLE.has(problem.code))
    if (unfixable.length) {
      for (const problem of unfixable) console.error(formatProblem(problem))
      console.error('tasks: fmt: refusing to rewrite a store with problems a rewrite cannot fix')
      return 1
    }
    let changed = 0
    for (const file of store.files) {
      const text = formatLane(
        file.lane,
        store.report.tasks.filter((task) => task.lane === file.lane),
        detectShape(file.text),
      )
      if (text !== file.text) {
        writeAtomic(join(dir, `${file.lane}.md`), text)
        changed++
      }
    }
    const indexText = renderIndex(store.report, lanes)
    if (!existsSync(readme) || readFileSync(readme, 'utf8') !== indexText) {
      writeAtomic(readme, indexText)
      changed++
    }
    console.log(`tasks: fmt wrote ${changed} file(s)`)
    return 0
  })
}

const USAGE = `creadev-tasks - the task store from a shell

  check   [dir] [--strict] [--reports <dir>] [--json]
  list    [dir] [--status s] [--lane L] [--owner who] [--json]
  next    [dir] [--lane L] [--limit n] [--json] [--claim owner]   work that can start now
  show    <KEY|prefix>
  add     --lane L --title "..." [--key KEY] [--status s] [--owner x] [--link ref]
  claim   <KEY> --owner x [--force]
  release <KEY> [--status todo]
  set     <KEY> [--status s] [--owner x] [--title "..."] [--link ref]
  close   <KEY> [--link ref]
  log     [dir] --title "..." (--body "..." | --file <path> | --stdin)
  mint    --lane L [-n count] [--owner x]
  fmt     [dir]
  index   [dir]
  upgrade [dir] --to v2          rewrite every lane into the v2 columns
  export  [dir] --tres <dir> [--check]   write the tresridge view, or check it
  export  [dir] --records <file> [--check]   write the board as a memstruct store
  migrate <file> --out <dir> --date YYYY-MM-DD [--lane LANE]

Every command takes --dir, and --date YYYY-MM-DD or --wall "<stamp>" to pin the day.`

function main(argv: string[]): number {
  // `--version` answers before parsing: the release ladder probes an installed
  // bin for its version, and a CLI that answers usage instead reads as no
  // version at all.
  if (argv[0] === '--version' || argv[0] === '-v' || argv[0] === 'version') {
    process.stdout.write(`${VERSION}\n`)
    return 0
  }
  if (argv[0] === 'help' || argv[0] === '--help' || argv[0] === '-h') {
    process.stdout.write(`${USAGE}\n`)
    return 0
  }

  let parsed: Args
  try {
    parsed = parseArgs(argv)
  } catch (error) {
    return refuse('', error)
  }
  const { command, positional, flags } = parsed
  const allowed = FLAGS[command]
  if (!allowed) {
    console.error(`tasks: unknown command "${command}" (check, list, show, add, claim, release, close, set, log, mint, fmt, index, migrate, --version)`)
    return 2
  }
  const unknown = Object.keys(flags).filter((name) => !allowed.includes(name))
  if (unknown.length) {
    const list = allowed.length ? allowed.map((name) => `--${name}`).join(', ') : 'none'
    console.error(`tasks: ${command} does not take ${unknown.map((name) => `--${name}`).join(', ')}; it takes ${list}`)
    return 2
  }

  // Where the store is: `--dir` always wins. Only the commands whose first
  // positional really is a directory fall back to it, so `close <KEY>` cannot
  // read the key as a path.
  const dir = flags.dir ?? positional[0] ?? 'labs/tasks'
  const storeDir = flags.dir ?? 'labs/tasks'

  switch (command) {
    case 'check':
      return check(dir, flags)
    case 'list':
      return list(dir, flags)
    case 'next':
      return nextUp(dir, flags)
    case 'show':
      return show(storeDir, positional[0])
    case 'add':
      // `add [dir]` - the only positional an add can carry is the store, since a
      // link is a flag. Anything after it is a link, not a second dir.
      return add(flags.dir ?? positional[0] ?? 'labs/tasks', flags, positional.slice(1))
    case 'claim':
      return claim(storeDir, positional[0], flags)
    case 'release':
      return release(storeDir, positional[0], flags)
    case 'close':
      return move(storeDir, positional[0], flags, positional.slice(1), true)
    case 'set':
      return move(storeDir, positional[0], flags, positional.slice(1), false)
    case 'log':
      return log(storeDir, flags)
    case 'fmt':
      return fmt(dir)
    case 'mint':
      return mint(flags.lane, Number(flags.n ?? flags.count ?? 1), storeDir, flags.scan ? [flags.scan] : [], flags)
    case 'index':
      return index(dir)
    case 'export':
      return exportTree(dir, flags)
    case 'upgrade': {
      if (flags.to !== 'v2') return refuse('upgrade', new Error('--to v2 is the only upgrade there is'))
      return upgrade(dir, flags)
    }
    case 'migrate': {
      const source = positional[0]
      if (!source) {
        console.error('tasks: migrate needs a source file, e.g. labs/TASKS.md')
        return 2
      }
      let day: string
      try {
        day = today(flags)
      } catch (error) {
        return refuse('migrate', error)
      }
      return migrate(source, flags.out ?? 'labs/tasks', day, flags.lane)
    }
    case 'help':
      process.stdout.write(`${USAGE}\n`)
      return 0
    default:
      return 2
  }
}

/**
 * Run only when this file is the program.
 *
 * `import.meta.url` would be the honest test, and it does not compile for the
 * CommonJS build, so the entry point is matched by name instead - against the
 * path the argument *resolves* to, not the path as typed.
 *
 * npm installs a `bin` as a symlink named after the bin
 * (`node_modules/.bin/creadev-tasks -> ../@creadev.org/tasks/dist/cli.js`) and
 * `npx` runs that shim from its own cache, so `process.argv[1]` is
 * `.../creadev-tasks`, which is not `cli.js`. Matching the typed path made every
 * documented invocation load the module, export `main` and exit 0 having done
 * nothing: `npx ... check --strict` was green on a store with a duplicate key.
 * Only `node <path>/cli.js`, a spelling no user types, worked. Resolving first
 * means a symlink to the entry is the entry.
 *
 * A test runner sets `VITEST`, which is checked first, so importing `main`,
 * `withLock` or `writeAtomic` never reads the test runner's own argv.
 */
export const isEntryPoint = (arg: string | undefined): boolean => {
  if (!arg) return false
  let entry = arg
  try {
    entry = realpathSync(arg)
  } catch {
    // A path that does not resolve is matched as typed, which is what a bundler
    // or a wrapper that rewrites argv gives us.
  }
  return /(^|[/\\])cli\.(js|ts)$/.test(entry)
}

const invokedDirectly = (): boolean => {
  if (process.env.VITEST || process.env.CREADEV_TASKS_LIB) return false
  return isEntryPoint(process.argv[1])
}

if (invokedDirectly()) {
  process.exitCode = main(process.argv.slice(2))
}

export { main }
