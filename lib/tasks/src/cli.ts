#!/usr/bin/env node
/**
 * creadev-tasks - the store from a shell.
 *
 *   creadev-tasks check  [dir]           validate (default: labs/tasks)
 *   creadev-tasks mint   --lane PAY -n 2 print new keys for a lane
 *   creadev-tasks index  [dir]           rewrite the store's README
 *   creadev-tasks migrate <file> --out <dir> --date YYYY-MM-DD
 *
 * Exit codes: 0 clean, 1 problems found, 2 the command was wrong.
 */

import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { KEY_RE, mintKeys } from './key.js'
import { migrateLegacy, migrationFiles } from './migrate.js'
import { readStore } from './read.js'
import { renderIndex } from './validate.js'
import { validateReports } from './validate.js'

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

function check(dir: string, json: boolean): number {
  const store = readStore({ dir })
  const reports = existsSync('labs/reports')
    ? readdirSync('labs/reports')
        .filter((name) => name.endsWith('.md'))
        .map((name) => ({ where: `labs/reports/${name}`, text: readFileSync(join('labs/reports', name), 'utf8') }))
    : []
  const problems = [...store.problems, ...validateReports(reports, store.report.tasks)]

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

function mint(lane: string | undefined, count: number, dir: string, extra: string[]): number {
  if (!lane) {
    console.error('tasks: --lane is required')
    return 2
  }
  const store = readStore({ dir })
  const existing = new Set(store.report.tasks.map((task) => task.id))
  for (const path of extra) {
    for (const match of readFileSync(path, 'utf8').match(KEY_RE) ?? []) existing.add(match)
  }
  try {
    for (const key of mintKeys(lane, existing, { count })) console.log(key)
  } catch (error) {
    console.error(`tasks: ${(error as Error).message}`)
    return 2
  }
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

function main(argv: string[]): number {
  const { command, positional, flags } = parseArgs(argv)
  const dir = flags.dir ?? positional[0] ?? 'labs/tasks'

  switch (command) {
    case 'check':
      return check(dir, flags.json === 'true')
    case 'mint':
      return mint(flags.lane, Number(flags.n ?? flags.count ?? 1), dir, flags.scan ? [flags.scan] : [])
    case 'index':
      return index(dir)
    case 'migrate': {
      const source = positional[0]
      if (!source) {
        console.error('tasks: migrate needs a source file, e.g. labs/TASKS.md')
        return 2
      }
      return migrate(source, flags.out ?? 'labs/tasks', flags.date ?? new Date().toISOString().slice(0, 10))
    }
    default:
      console.error(`tasks: unknown command "${command}" (check, mint, index, migrate)`)
      return 2
  }
}

process.exitCode = main(process.argv.slice(2))
