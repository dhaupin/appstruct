#!/usr/bin/env node
/**
 * creadev-tasks - the store from a shell.
 *
 *   creadev-tasks check  [dir]           validate (default: labs/tasks)
 *   creadev-tasks list   [dir]           open rows, as text or --json
 *   creadev-tasks add    --lane PAY --title "..." [--status todo] [--owner x]
 *                        [--link #12 ...] [--date YYYY-MM-DD | --wall "<stamp>"]
 *   creadev-tasks close  <KEY> [--link ...] [--date ...]
 *   creadev-tasks set    <KEY> [--status ...] [--owner ...] [--title ...] [--link ...]
 *   creadev-tasks log    [dir] --title "..." (--body "..." | --file <path> | --stdin)
 *                        [--date YYYY-MM-DD | --wall "<stamp>"]
 *   creadev-tasks mint   --lane PAY -n 2 print new keys for a lane
 *   creadev-tasks show   T0Q7X           resolve a key or a unique prefix
 *   creadev-tasks fmt    [dir]           rewrite every lane file and the README
 *   creadev-tasks index  [dir]           rewrite the store's README only
 *   creadev-tasks migrate <file> --out <dir> --date YYYY-MM-DD
 *   creadev-tasks --version              print the package version
 *
 * Exit codes: 0 clean, 1 problems found, 2 the command was wrong.
 */

import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { dayOf } from './day.js'
import { mintDiffKeys, mintKeys, parseIdConfig, parseKey, scanKeys, type IdFamily } from './key.js'
import { migrateLegacy, migrationFiles } from './migrate.js'
import { addTask, appendLog, type LogEntry, updateTask } from './mutate.js'
import { readStore } from './read.js'
import { formatLane, parseLane, type Task, type TaskStatus } from './store.js'
import { renderIndex, validateIndex } from './validate.js'
import { validateReports } from './validate.js'

/** Kept beside the package version by a test, so the two cannot drift. */
export const VERSION = '0.2.1'

interface Args {
  command: string
  positional: string[]
  flags: Record<string, string>
}

function parseArgs(argv: string[]): Args {
  const [command = 'check', ...rest] = argv
  const positional: string[] = []
  const flags: Record<string, string> = {}
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i]
    if (arg.startsWith('--')) {
      const [name, inline] = arg.slice(2).split('=')
      if (inline !== undefined) flags[name] = inline
      else if (rest[i + 1] && !rest[i + 1].startsWith('-')) flags[name] = rest[++i]
      else flags[name] = 'true'
    } else if (arg.startsWith('-') && arg.length === 2) {
      flags[arg.slice(1)] = rest[++i] ?? 'true'
    } else {
      positional.push(arg)
    }
  }
  return { command, positional, flags }
}

/**
 * `labs/tasks/tasks.config.json` - one optional file, read by every command that
 * mints. Absent means serial, which is what every store that predates diff mode
 * is, so no repo has to add the file to keep working.
 */
export function readIdConfig(dir: string): { mode: IdFamily; epoch: string } {
  const path = join(dir, 'tasks.config.json')
  if (!existsSync(path)) return { mode: 'serial', epoch: '2026-01-01' }
  return parseIdConfig(JSON.parse(readFileSync(path, 'utf8')), path)
}

function check(dir: string, json: boolean): number {
  const store = readStore({ dir })
  const reports = existsSync('labs/reports')
    ? readdirSync('labs/reports')
        .filter((name) => name.endsWith('.md'))
        .map((name) => ({ where: `labs/reports/${name}`, text: readFileSync(join('labs/reports', name), 'utf8') }))
    : []
  const lanes = store.files.map((file) => file.lane).sort()
  const readme = join(dir, 'README.md')
  const index = validateIndex(store.report, lanes, existsSync(readme) ? readFileSync(readme, 'utf8') : null)
  const problems = [...store.problems, ...index, ...validateReports(reports, store.report.tasks)]

  if (json) {
    console.log(JSON.stringify({ tasks: store.report.tasks.length, counts: store.report.counts, problems }, null, 2))
  } else {
    for (const problem of problems) console.error(`tasks: ${problem.where}: ${problem.message} [${problem.code}]`)
    const open = store.report.tasks.filter((task) => task.status !== 'done').length
    const verdict = problems.length ? 'FAIL' : 'PASS'
    console.log(`tasks: ${verdict} (${store.report.tasks.length} task(s), ${open} open, ${problems.length} problem(s))`)
  }
  return problems.length ? 1 : 0
}

function mint(lane: string | undefined, count: number, dir: string, extra: string[], flags: Record<string, string>): number {
  if (!lane) {
    console.error('tasks: --lane is required')
    return 2
  }
  const store = readStore({ dir })
  const existing = new Set(store.report.tasks.map((task) => task.id))
  for (const path of extra) {
    for (const key of scanKeys(readFileSync(path, 'utf8'))) existing.add(key)
  }
  try {
    const config = readIdConfig(dir)
    const mode = (flags.mode as IdFamily | undefined) ?? config.mode
    if (mode !== 'serial' && mode !== 'diff') throw new Error(`--mode must be "serial" or "diff", got "${mode}"`)
    const keys =
      mode === 'diff'
        ? mintDiffKeys(lane, existing, { count, epoch: config.epoch })
        : mintKeys(lane, existing, { count })
    for (const key of keys) console.log(key)
  } catch (error) {
    console.error(`tasks: ${(error as Error).message}`)
    return 2
  }
  return 0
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
  if (store.problems.length) for (const problem of store.problems) console.error(`tasks: ${problem.where}: ${problem.message}`)
  const lanes = store.files.map((file) => file.lane).sort()
  writeFileSync(join(dir, 'README.md'), renderIndex(store.report, lanes))
  console.log(`tasks: index written for ${lanes.length} lane(s)`)
  return store.problems.length ? 1 : 0
}

function migrate(source: string, out: string, date: string): number {
  const text = readFileSync(source, 'utf8')
  const migration = migrateLegacy(text, date)
  for (const problem of migration.problems) console.error(`tasks: ${source}: ${problem}`)
  const files = migrationFiles(migration)
  for (const file of files) {
    const target = join(out, file.path)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, file.text)
    console.log(`tasks: wrote ${target}`)
  }
  const lanes = Object.keys(migration.lanes).length
  console.log(`tasks: migrated ${lanes} lane(s), ${migration.logs.length} log entr(ies) from ${source}`)
  return 0
}


/** `--date` is a literal day (a backfill); otherwise the day comes from the stamp. */
const today = (flags: Record<string, string>): string => flags.date ?? dayOf(flags.wall)

/** Every key in the store under `dir`, so a mint cannot collide across lanes. */
function storeKeys(dir: string): Set<string> {
  return new Set(readStore({ dir }).report.tasks.map((task) => task.id))
}

/** The rows of one lane, or none when the file does not exist yet. */
function laneTasks(dir: string, lane: string): Task[] {
  const path = join(dir, `${lane}.md`)
  if (!existsSync(path)) return []
  const parsed = parseLane(lane, readFileSync(path, 'utf8'), `${dir}/${lane}.md`)
  if (parsed.problems.length) {
    const [problem] = parsed.problems
    throw new Error(`${problem.where}: ${problem.message} [${problem.code}]`)
  }
  return parsed.tasks
}

function writeLane(dir: string, lane: string, tasks: Task[]): void {
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, `${lane}.md`), formatLane(lane, tasks))
}

function refuse(command: string, error: unknown): number {
  console.error(`tasks: ${command}: ${(error as Error).message}`)
  return 2
}

function add(dir: string, flags: Record<string, string>, extra: string[]): number {
  const lane = (flags.lane ?? '').toUpperCase()
  if (!lane) return refuse('add', new Error('--lane is required'))
  try {
    const tasks = laneTasks(dir, lane)
    const existing = storeKeys(dir)
    const { task, tasks: next } = addTask(tasks, {
      lane,
      title: flags.title ?? '',
      status: flags.status as TaskStatus | undefined,
      owner: flags.owner,
      updated: today(flags),
      links: [...(flags.link ? [flags.link] : []), ...extra],
      existing,
      id: { mode: readIdConfig(dir).mode, epoch: readIdConfig(dir).epoch },
    })
    writeLane(dir, lane, next)
    console.log(task.id)
    return 0
  } catch (error) {
    return refuse('add', error)
  }
}

function move(dir: string, id: string | undefined, flags: Record<string, string>, extra: string[], close: boolean): number {
  if (!id) return refuse('set', new Error('a task key is required, e.g. T052-PAY-EJ2DK'))
  const lane = parseKey(id)?.lane
  if (!lane) return refuse('set', new Error(`"${id}" is not a task key`))
  try {
    const tasks = laneTasks(dir, lane)
    const before = tasks.find((task) => task.id === id)
    if (!before) throw new Error(`no task ${id} in ${lane}.md`)
    const links = flags.link || extra.length
      ? [...new Set([...before.links, ...(flags.link ? [flags.link] : []), ...extra])]
      : undefined
    const { task, tasks: next } = updateTask(tasks, id, {
      title: flags.title,
      status: close ? 'done' : (flags.status as TaskStatus | undefined),
      owner: flags.owner,
      updated: today(flags),
      links,
    })
    writeLane(dir, lane, next)
    console.log(`${task.id} ${task.status}${task.links.length ? ' ' + task.links.join(' ') : ''}`)
    return 0
  } catch (error) {
    return refuse(close ? 'close' : 'set', error)
  }
}

function list(dir: string, flags: Record<string, string>): number {
  const store = readStore({ dir })
  const wanted = flags.status
  const lane = flags.lane?.toUpperCase()
  const rows = store.report.tasks.filter(
    (task) => (!wanted || task.status === wanted) && (!lane || task.lane === lane),
  )
  if (flags.json === 'true') {
    console.log(JSON.stringify(rows, null, 2))
    return store.problems.length ? 1 : 0
  }
  for (const task of rows) {
    const refs = task.links.length ? ` ${task.links.join(' ')}` : ''
    console.log(`${task.id}  ${task.status.padEnd(11)} ${task.title}${refs}`)
  }
  const open = rows.filter((task) => task.status !== 'done').length
  console.log(`tasks: ${rows.length} row(s), ${open} open`)
  return store.problems.length ? 1 : 0
}

function log(dir: string, flags: Record<string, string>): number {
  const body = flags.stdin === 'true'
    ? readFileSync(0, 'utf8')
    : flags.file
      ? readFileSync(flags.file, 'utf8')
      : flags.body ?? ''
  try {
    const date = today(flags)
    const path = join(dir, 'log', `${date}.md`)
    const entry: LogEntry = { heading: flags.title, body }
    const existing = existsSync(path) ? readFileSync(path, 'utf8') : null
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, appendLog(existing, date, entry))
    console.log(`tasks: appended to ${path}`)
    return 0
  } catch (error) {
    return refuse('log', error)
  }
}

function fmt(dir: string): number {
  const store = readStore({ dir })
  // Problems a rewrite repairs: order, and the index that summarises it.
  const FIXABLE = new Set(['row-order', 'stale-index'])
  const lanes = store.files.map((file) => file.lane).sort()
  const readme = join(dir, 'README.md')
  const index = validateIndex(store.report, lanes, existsSync(readme) ? readFileSync(readme, 'utf8') : null)
  const unfixable = [...store.problems, ...index].filter((problem) => !FIXABLE.has(problem.code))
  if (unfixable.length) {
    for (const problem of unfixable) console.error(`tasks: ${problem.where}: ${problem.message} [${problem.code}]`)
    console.error('tasks: fmt: refusing to rewrite a store with problems a rewrite cannot fix')
    return 1
  }
  let changed = 0
  for (const file of store.files) {
    const text = formatLane(file.lane, store.report.tasks.filter((task) => task.lane === file.lane))
    if (text !== file.text) {
      writeFileSync(join(dir, `${file.lane}.md`), text)
      changed++
    }
  }
  const indexText = renderIndex(store.report, lanes)
  if (!existsSync(join(dir, 'README.md')) || readFileSync(join(dir, 'README.md'), 'utf8') !== indexText) {
    writeFileSync(join(dir, 'README.md'), indexText)
    changed++
  }
  console.log(`tasks: fmt wrote ${changed} file(s)`)
  return 0
}

function main(argv: string[]): number {
  // `--version` answers before parsing: the release ladder probes an installed
  // bin for its version, and a CLI that answers usage instead reads as no
  // version at all.
  if (argv[0] === '--version' || argv[0] === '-v' || argv[0] === 'version') {
    process.stdout.write(`${VERSION}\n`)
    return 0
  }

  const { command, positional, flags } = parseArgs(argv)
  // Where the store is: `--dir` always wins. Only the commands whose first
  // positional really is a directory fall back to it, so `close <KEY>` cannot
  // read the key as a path.
  const dir = flags.dir ?? positional[0] ?? 'labs/tasks'
  const storeDir = flags.dir ?? 'labs/tasks'

  switch (command) {
    case 'check':
      return check(dir, flags.json === 'true')
    case 'list':
      return list(dir, flags)
    case 'show':
      return show(storeDir, positional[0])
    case 'add':
      // `add [dir]` - the only positional an add can carry is the store, since a
      // link is a flag. Anything after it is a link, not a second dir.
      return add(flags.dir ?? positional[0] ?? 'labs/tasks', flags, positional.slice(1))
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
      return migrate(source, flags.out ?? 'labs/tasks', day)
    }
    default:
      console.error(`tasks: unknown command "${command}" (check, list, show, add, close, set, log, mint, fmt, index, migrate, --version)`)
      return 2
  }
}

process.exitCode = main(process.argv.slice(2))
