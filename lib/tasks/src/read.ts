/**
 * Reading a store off disk.
 *
 * Kept apart from `validate.ts` so the rules stay testable as data: everything
 * above this line answers questions about strings, and only this file knows a
 * filesystem exists.
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

import { LANE_RE } from './key.js'
import { type LaneInput } from './store.js'
import { type StoreReport, validateStore } from './validate.js'

export interface ReadStoreOptions {
  /** Directory holding `<LANE>.md` and `log/`. */
  dir: string
  /** Path shown in problems. Defaults to `dir`. */
  label?: string
}

export interface ReadStore {
  report: StoreReport
  files: LaneInput[]
  logs: { where: string; text: string }[]
  /** Structural complaints about the directory itself. */
  problems: StoreReport['problems']
}

const isDir = (path: string): boolean => existsSync(path) && statSync(path).isDirectory()

export function readStore(options: ReadStoreOptions): ReadStore {
  const label = options.label ?? options.dir
  const problems: StoreReport['problems'] = []
  const files: LaneInput[] = []
  const logs: { where: string; text: string }[] = []

  if (!isDir(options.dir)) {
    problems.push({ code: 'no-store', where: label, message: `no task store at ${options.dir}; run the migration (see README)` })
    return { report: { tasks: [], problems, counts: {} }, files, logs, problems }
  }

  for (const entry of readdirSync(options.dir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.md')) continue
    if (entry.name === 'README.md') continue
    const lane = entry.name.replace(/\.md$/, '')
    if (!LANE_RE.test(lane)) {
      problems.push({
        code: 'bad-lane-file',
        where: `${label}/${entry.name}`,
        message: `${entry.name} is not a lane file; a lane is ${LANE_RE} (CORE, PAY, SANDWICH), so the name is the lane`,
      })
      continue
    }
    const where = `${label}/${entry.name}`
    files.push({ lane, text: readFileSync(join(options.dir, entry.name), 'utf8'), where })
  }

  const logDir = join(options.dir, 'log')
  if (isDir(logDir)) {
    for (const entry of readdirSync(logDir)) {
      if (!entry.endsWith('.md')) continue
      const date = entry.replace(/\.md$/, '')
      const where = `${label}/log/${entry}`
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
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

  const report = validateStore(files)
  problems.push(...report.problems)

  return { report: { ...report, problems }, files, logs, problems }
}
