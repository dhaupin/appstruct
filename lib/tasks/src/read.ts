/**
 * Reading a store off disk.
 *
 * Kept apart from `validate.ts` so the rules stay testable as data: everything
 * above this line answers questions about strings, and only this file knows a
 * filesystem exists.
 *
 * A store that silently reads as empty is the failure this file guards against.
 * `readdirSync` reports a symlink as `DT_LNK`, not `DT_REG`, so `isFile()` is
 * false for `CORE.md -> ../somewhere`; a rename to `CORE.MD` is a different
 * string from `CORE.md`. Both used to be skipped without a word, and `check`
 * answered `PASS (0 task(s))` for a store whose rows were all still there.
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { DEFAULT_EPOCH, LANE_RE, parseIdConfig, type IdConfig } from './key.js'
import { isRealDate, type LaneInput } from './store.js'
import { type StoreReport, validateStore } from './validate.js'
import { RESERVED_FILE, parseReserved, type Reservation } from './reserved.js'
import { parseReportsConfig, type ReportsConfig } from './reports.js'

export interface ReadStoreOptions {
  /** Directory holding `<LANE>.md` and `log/`. */
  dir: string
  /** Path shown in problems. Defaults to `dir`. */
  label?: string
  /** Numbers policy when the store has no `tasks.config.json`. */
  numbers?: IdConfig['numbers']
}

export interface ReadStore {
  report: StoreReport
  files: LaneInput[]
  logs: { where: string; text: string }[]
  /** Structural complaints about the directory itself. */
  problems: StoreReport['problems']
  /** Allocations from `reserved.json`, in `seq` order. */
  reservations: Reservation[]
  /** `tasks.config.json`, validated; the default config when the file is absent. */
  config: IdConfig
  /** Which receipts are history, resolved against `dir`; empty when nothing is declared. */
  reports: ReportsConfig
}

const isDir = (path: string): boolean => existsSync(path) && statSync(path).isDirectory()

const readJson = (path: string): { value: unknown; error: string | null } => {
  try {
    return { value: JSON.parse(readFileSync(path, 'utf8')), error: null }
  } catch (error) {
    return { value: null, error: (error as Error).message }
  }
}

export function readStore(options: ReadStoreOptions): ReadStore {
  const label = options.label ?? options.dir
  const problems: StoreReport['problems'] = []
  const files: LaneInput[] = []
  const logs: { where: string; text: string }[] = []
  let config: IdConfig = { family: 'serial', accepts: ['serial'], epoch: DEFAULT_EPOCH, numbers: options.numbers ?? 'global', tags: [] }
  let reports: ReportsConfig = { archive: [] }

  if (!isDir(options.dir)) {
    problems.push({ code: 'no-store', where: label, message: `no task store at ${options.dir}; run the migration (see README)` })
    return { report: { tasks: [], problems, counts: {} }, files, logs, problems, reservations: [], config, reports }
  }

  // The config is read before the rows, because it decides whether two lanes may
  // share a number, and a check that skipped a broken config would grade a store
  // against a policy nobody wrote.
  const configPath = join(options.dir, 'tasks.config.json')
  if (existsSync(configPath)) {
    const { value, error } = readJson(configPath)
    if (error) {
      problems.push({ code: 'bad-config', where: `${label}/tasks.config.json`, message: `not JSON: ${error}` })
    } else {
      try {
        config = parseIdConfig(value, `${label}/tasks.config.json`)
        reports = parseReportsConfig(value, `${label}/tasks.config.json`)
      } catch (parseError) {
        problems.push({ code: 'bad-config', where: `${label}/tasks.config.json`, message: (parseError as Error).message })
      }
    }
  }

  // A declared archive that is not there is a config error, not an empty
  // archive: the declaration is what keeps 150 receipts out of the gate, and a
  // typo in it would silently put them back (or silently grade nothing).
  for (const value of reports.archive) {
    const path = resolve(options.dir, value)
    if (!isDir(path)) {
      problems.push({
        code: 'archive-missing',
        where: `${label}/tasks.config.json`,
        message: `reports.archive names ${value}, which is not a directory; create it or drop the declaration`,
      })
    }
  }

  for (const entry of readdirSync(options.dir, { withFileTypes: true })) {
    const where = `${label}/${entry.name}`
    if (entry.isSymbolicLink()) {
      // Reading through it would grade a file the repo does not contain; skipping
      // it silently is how a lane disappears from the gate.
      problems.push({
        code: 'lane-symlink',
        where,
        message: `${entry.name} is a symlink; a lane file is a plain file in the store, so the gate reads the same bytes git does`,
      })
      continue
    }
    if (!entry.isFile()) continue
    if (entry.name === 'README.md' || entry.name === RESERVED_FILE || entry.name === 'tasks.config.json') continue
    if (!entry.name.endsWith('.md')) {
      // `CORE.MD`, `CORE.md.bak`: a lane-shaped name the gate would otherwise ignore.
      if (/\.md$/i.test(entry.name)) {
        problems.push({ code: 'lane-case', where, message: `${entry.name} ends in ${entry.name.slice(-3)}; a lane file is named <LANE>.md` })
      }
      continue
    }
    const lane = entry.name.replace(/\.md$/, '')
    if (!LANE_RE.test(lane)) {
      problems.push({
        code: 'bad-lane-file',
        where,
        message: `${entry.name} is not a lane file; a lane is ${LANE_RE} (CORE, PAY, SANDWICH), so the name is the lane`,
      })
      continue
    }
    files.push({ lane, text: readFileSync(join(options.dir, entry.name), 'utf8'), where })
  }

  if (files.length === 0) {
    problems.push({
      code: 'no-lanes',
      where: label,
      message: 'the store holds no lane files; a store with nothing to check passes everything, so it is refused instead',
    })
  }

  const reservedPath = join(options.dir, RESERVED_FILE)
  let reservations: Reservation[] = []
  if (existsSync(reservedPath)) {
    const { value, error } = readJson(reservedPath)
    if (error) {
      problems.push({ code: 'bad-reserved', where: `${label}/${RESERVED_FILE}`, message: `not JSON: ${error}` })
    } else {
      const parsed = parseReserved(value, `${label}/${RESERVED_FILE}`)
      reservations = parsed.reservations
      for (const message of parsed.problems) problems.push({ code: 'bad-reserved', where: `${label}/${RESERVED_FILE}`, message })
      for (const message of parsed.warnings) {
        problems.push({ code: 'duplicate-seq', where: `${label}/${RESERVED_FILE}`, severity: 'warning', message })
      }
    }
  }

  const logDir = join(options.dir, 'log')
  if (isDir(logDir)) {
    for (const entry of readdirSync(logDir)) {
      if (!entry.endsWith('.md')) continue
      const date = entry.replace(/\.md$/, '')
      const where = `${label}/log/${entry}`
      if (!isRealDate(date)) {
        problems.push({ code: 'bad-log-name', where, message: 'a log file is named for its date: 2026-12-21.md' })
        continue
      }
      const text = readFileSync(join(logDir, entry), 'utf8')
      if (!text.split('\n').some((line) => line.trim() === `# ${date}`)) {
        problems.push({ code: 'bad-log-heading', where, message: `no "# ${date}" heading; the date must appear in the file, not only in its name` })
      }
      logs.push({ where, text })
    }
  }

  const report = validateStore(files, {
    numbers: config.numbers,
    accepts: config.accepts,
    family: config.family,
    relations: true,
    tags: config.tags,
  })
  problems.push(...report.problems)

  return { report: { ...report, problems }, files, logs, problems, reservations, config, reports }
}
