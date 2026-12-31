/**
 * Which receipts the gate grades, and which are history.
 *
 * A receipt names the task it was written for, and `check` grades that claim:
 * a key no lane file lists is `unknown-report-key`. That rule is right for a
 * store that grew with its receipts, and wrong for every store that was migrated
 * out of a notebook - the receipts predate the store, so every one of them cites
 * a key the store never issued. synmergia's adoption read 150 receipts into 600
 * errors against a store holding ten rows, and the only lever was `--reports`,
 * which turns the feature off for the whole archive.
 *
 * There is no date to grade against. A receipt is named for its key, not its day
 * (`T001_SYN_4CY3K_TASK_KEYS_ADOPTION.md`), carries no frontmatter, and a file's
 * mtime in CI is the checkout - so a `--reports-since` knob would grade every
 * receipt in the archive as new and fix nothing. The boundary has to be
 * declared, and the one thing a declaration can say exactly is a place:
 *
 *     { "reports": { "archive": ["../reports/archive"] } }
 *
 * A receipt under a declared archive is history. It is not read and not graded,
 * `check` counts it out loud, and everything else is graded exactly as before -
 * so a new receipt dropped in the graded directory cannot hide in the archive by
 * accident. Moving the old receipts is one `git mv`; the alternative, a flag in
 * CI, is the fork of the receipts convention that this replaces.
 */

import { isAbsolute, relative, resolve } from 'node:path'

export interface ReportsConfig {
  /** Directories, as written in `tasks.config.json`, whose receipts are history. */
  archive: string[]
}

const NO_REPORTS: ReportsConfig = { archive: [] }

/**
 * The `reports` block of `tasks.config.json`, validated. Strict about its own
 * keys for the same reason `parseIdConfig` is: a misspelled `archives` that
 * silently means "grade everything" is a gate that reports the same 600 errors
 * the adopter just declared away.
 */
export function parseReportsConfig(raw: unknown, where = 'tasks.config.json'): ReportsConfig {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`tasks: ${where}: expected an object`)
  }
  const reports = (raw as { reports?: unknown }).reports
  if (reports === undefined) return NO_REPORTS
  if (reports === null || typeof reports !== 'object' || Array.isArray(reports)) {
    throw new Error(`tasks: ${where}: "reports" must be an object`)
  }
  const known = ['archive']
  const unknown = Object.keys(reports).filter((key) => !known.includes(key))
  if (unknown.length) {
    throw new Error(`tasks: ${where}: unknown reports key(s) ${unknown.join(', ')}; expected ${known.join(', ')}`)
  }
  const archive = (reports as { archive?: unknown }).archive
  if (archive === undefined) return NO_REPORTS
  if (!Array.isArray(archive) || archive.length === 0) {
    throw new Error(`tasks: ${where}: reports.archive must be a non-empty array of directories, got ${JSON.stringify(archive)}`)
  }
  const dirs: string[] = []
  for (const value of archive) {
    if (typeof value !== 'string' || value.trim() === '') {
      throw new Error(`tasks: ${where}: reports.archive contains ${JSON.stringify(value)}; an archive is a directory path`)
    }
    dirs.push(value.trim())
  }
  return { archive: [...new Set(dirs)] }
}

/**
 * True when `path` is inside one of `archive`. Both sides are resolved, so a
 * relative declaration, a `..` in it and a trailing slash all compare as the
 * place they name. `archive` holds paths already resolved against the store.
 */
export function isArchived(path: string, archive: string[]): boolean {
  if (archive.length === 0) return false
  const target = resolve(path)
  return archive.some((dir) => {
    const rel = relative(resolve(dir), target)
    return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
  })
}
