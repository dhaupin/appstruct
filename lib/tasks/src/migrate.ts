/**
 * `labs/TASKS.md` in, lane files out.
 *
 * The old file is one table with a free-text last column, which is why every
 * branch that shipped anything edited the same line and conflicted. The note
 * column is the valuable half of it, so it is not dropped: it moves to the
 * dated log, where an append is the natural operation. A row keeps the task,
 * its status and nothing else.
 */

import { dirname, join, relative, resolve, sep } from 'node:path'

import { type Task, type TaskStatus, STATUSES, formatLane, isRealDate } from './store.js'
import { parseKey, scanKeys } from './key.js'

export interface MigratedLog {
  date: string
  /** The heading the section carried, when it had one beyond its date. */
  heading?: string
  body: string
}

export interface Migration {
  lanes: Record<string, Task[]>
  logs: MigratedLog[]
  /** Problems worth a human's attention: rows whose lane cannot be inferred, odd statuses. */
  problems: string[]
  /**
   * Set when the file cannot become a store. A ledger that cites keys but has no
   * table is the common case: synmergia's 11k-line session log migrates to zero
   * lanes, and a migration that reports success there hands back a store that
   * passes every check because it holds nothing.
   */
  refusal: string | null
}

/**
 * `## 2026-12-14`, `## Session 2026-12-14`, and the suffixed form every adopter
 * writes - `## 2026-12-14b -- round 117: the school ink is a PIXEL`. The suffix
 * is a session id inside the day, not a different day: the log file is named for
 * the date, and the heading keeps the suffix so nothing is lost.
 */
const SECTION_RE = /^##\s+(?:Session\s+)?(\d{4}-\d{2}-\d{2})([a-z]?)\s*(.*)$/
const ANY_SECTION_RE = /^##\s+(.+?)\s*$/

/**
 * `In progress`, `IN-PROGRESS`, `wip`, `done ✅` and `landed` all mean one of four
 * things. The extra spellings are the ones the three adopters actually wrote:
 * vant says `landed`, mycelium says `done: merged through PR #272` and
 * `prd-written`.
 */
export function normaliseStatus(raw: string): TaskStatus | null {
  const value = raw
    .toLowerCase()
    .replace(/[^a-z ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  const table: Record<string, TaskStatus> = {
    '': 'todo',
    todo: 'todo',
    open: 'todo',
    'prd written': 'todo',
    prdwritten: 'todo',
    'in progress': 'in progress',
    inprogress: 'in progress',
    wip: 'in progress',
    doing: 'in progress',
    active: 'in progress',
    started: 'in progress',
    claimed: 'in progress',
    blocked: 'blocked',
    waiting: 'blocked',
    'on hold': 'blocked',
    paused: 'blocked',
    stalled: 'blocked',
    done: 'done',
    landed: 'done',
    merged: 'done',
    closed: 'done',
    resolved: 'done',
    fixed: 'done',
    verified: 'done',
    complete: 'done',
    completed: 'done',
    shipped: 'done',
  }
  if (table[value]) return table[value]
  // "blocked on review", "done pending merge" - the first word is the status and
  // the rest is a note that belongs in the log.
  const [head] = value.split(' ')
  return table[head] ?? null
}

const cells = (line: string): string[] =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim())

/**
 * Read one legacy file. Table rows become tasks keyed by the lane inside their
 * key; `## Session <date>` sections become log entries under that date.
 *
 * Two things had no date of their own and are dated with `runDate` rather than
 * dropped: the notes carried out of the table's last column, and a section whose
 * heading is not a date (`## Initial stamp`). A migration that loses prose is a
 * migration nobody trusts, and the undated sections are often the ones that say
 * why the repo exists.
 */
export function migrateLegacy(text: string, runDate: string): Migration {
  if (!isRealDate(runDate)) throw new Error(`tasks: runDate must be a real YYYY-MM-DD date, got "${runDate}"`)

  const lanes: Record<string, Task[]> = {}
  const logs: MigratedLog[] = []
  const problems: string[] = []
  const carried: string[] = []

  let section: { date: string; heading: string } | null = null
  let heading: string | null = null
  let buffer: string[] = []
  // A file's opening prose sits before the first heading, and the oldest repos in
  // this family open with the paragraph that says what the file is for. Reading
  // only inside sections dropped it without a word.
  const preamble: string[] = []

  const flush = () => {
    if (section) {
      const body = buffer.join('\n').trim()
      if (body || section.heading) logs.push({ date: section.date, heading: section.heading || undefined, body })
    } else if (heading) {
      // Undated section: keep it, under the day the migration ran.
      const body = buffer.join('\n').trim()
      if (body) logs.push({ date: runDate, heading, body })
    }
    section = null
    heading = null
    buffer = []
  }

  for (const line of text.split('\n')) {
    const dated = SECTION_RE.exec(line)
    if (dated) {
      flush()
      // The heading is kept whole, suffix and title included: `2026-12-14b -- round
      // 117` is a session id, and a migration that rewrites it breaks the link
      // from the ledger to the report that cites it.
      const title = line.replace(/^##\s+/, '').trim()
      const day = dated[1] ?? ''
      if (!isRealDate(day)) {
        // A section dated `2026-02-30` would become `log/2026-02-30.md`, which the
        // store's own log check refuses. The prose is kept under the run date.
        problems.push(`${day} is not a real date; the section was filed under ${runDate}`)
        heading = title
        continue
      }
      section = { date: day, heading: title === day ? '' : title }
      continue
    }
    const undated = ANY_SECTION_RE.exec(line)
    if (undated) {
      flush()
      heading = undated[1]
      continue
    }

    if (!line.trim().startsWith('|')) {
      if (section || heading) buffer.push(line)
      else if (!/^#\s/.test(line)) preamble.push(line)
      continue
    }

    const row = cells(line)
    const key = row[0] ?? ''
    const parsed = parseKey(key)
    if (!parsed) {
      // Header, separator and prose tables fall through here.
      if (section || heading) buffer.push(line)
      continue
    }

    const lane = parsed.lane
    const title = row[1] ?? ''
    const status = normaliseStatus(row[2] ?? '')
    if (!status) {
      problems.push(`${key}: status "${row[2]}" is not one of ${STATUSES.join(', ')} - recorded as todo`)
    }
    const notes = row.slice(3).join(' | ').trim()
    if (notes && notes !== '-') carried.push(`- **${key}** ${notes}`)

    lanes[lane] = lanes[lane] ?? []
    if (lanes[lane].some((task) => task.id === parsed.id)) {
      problems.push(`${key}: listed twice; the second row was dropped`)
      continue
    }
    lanes[lane].push({
      id: parsed.id,
      lane,
      title: title.replace(/\s+/g, ' ').trim(),
      status: status ?? 'todo',
      owner: '',
      updated: '',
      links: [],
    })
  }
  flush()

  const opening = preamble.join('\n').trim()
  if (opening) logs.push({ date: runDate, body: opening })

  if (carried.length) {
    logs.push({
      date: runDate,
      body: ['Notes carried out of the old table, one line per task:', '', ...carried].join('\n'),
    })
  }

  // A ledger whose keys live in prose - a session log with a `Task key:` line per
  // section, which is what vant and synmergia keep - has no table to convert. The
  // keys are still real, so a store built from it would be empty while the gate
  // said PASS. Refuse and say which shape is missing.
  const cited = new Set(scanKeys(text))
  let refusal: string | null = null
  if (Object.keys(lanes).length === 0 && cited.size > 0) {
    refusal =
      `no table rows, but ${cited.size} task key(s) are cited in the prose. ` +
      'This file is a session log, not a task table: keep it as log/<date>.md and open a lane file for the work that is still open.'
  } else if (Object.keys(lanes).length === 0) {
    refusal = 'no table rows and no task keys: nothing here is a task'
  }

  return { lanes, logs, problems, refusal }
}

/**
 * Re-express every relative link in `text` for the directory the prose is about
 * to live in.
 *
 * A notebook sits in `labs/` and links its neighbours as `./reports/x.md` and
 * `./TASKS_ARCHIVE.md`. The migration writes that prose into `labs/tasks/log/`,
 * one directory deeper, so those links resolve to `labs/tasks/log/reports/x.md`
 * - dead. synmergia's docs link gate found 124 of them in 13 files, and an
 * adopter who does not run a link gate ships them silently.
 *
 * A relative link is relative to the file holding it, so it moves with the file:
 * that is the whole rule, and it covers `./x`, `../x` and a bare `x` alike.
 * Absolute paths (`/x`), URLs (`https:`, `mailto:`), protocol-relative (`//x`)
 * and a bare fragment (`#x`) name somewhere else and are left alone, as is a
 * query or fragment suffix on a link that does move.
 */
export function rebaseLinks(text: string, fromDir: string, toDir: string): string {
  if (resolve(fromDir) === resolve(toDir)) return text

  const target = (raw: string): string => {
    const wrapped = raw.startsWith('<') && raw.endsWith('>')
    const link = wrapped ? raw.slice(1, -1) : raw
    if (link === '' || link.startsWith('#') || link.startsWith('/') || link.startsWith('\\')) return raw
    if (/^[a-z][a-z0-9+.-]*:/i.test(link)) return raw
    const cut = link.search(/[#?]/)
    const path = cut === -1 ? link : link.slice(0, cut)
    const suffix = cut === -1 ? '' : link.slice(cut)
    if (path === '') return raw
    let next = relative(toDir, resolve(fromDir, path)).split(sep).join('/')
    if (next === '') next = '.'
    if (!next.startsWith('.') && link.startsWith('./')) next = `./${next}`
    return wrapped ? `<${next}${suffix}>` : `${next}${suffix}`
  }

  return (
    text
      // `[label](target "title")` and `![alt](target)`: the title is optional and
      // stays where it is.
      .replace(/\]\(\s*(<[^>]*>|[^()\s]+)((?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?)\s*\)/g, (_match, link: string, title: string) => `](${target(link)}${title ?? ''})`)
      // `[label]: target` - a reference definition, which is a link nobody sees.
      .replace(/^(\s{0,3}\[[^\]]+\]:\s*)(<[^>]*>|\S+)/gm, (_match, head: string, link: string) => `${head}${target(link)}`)
  )
}

export interface MigrationFilesOptions {
  /** The legacy file the prose came from; its links are relative to its directory. */
  source?: string
  /** The store the files are written into. Log prose lands one level deeper, in `log/`. */
  out?: string
}

/** The files a migration writes, ready to commit. */
export function migrationFiles(migration: Migration, options: MigrationFilesOptions = {}): { path: string; text: string }[] {
  const files: { path: string; text: string }[] = []
  for (const lane of Object.keys(migration.lanes).sort()) {
    files.push({ path: `${lane}.md`, text: formatLane(lane, migration.lanes[lane]) })
  }

  // The prose moves from the notebook's directory into `log/`, so its relative
  // links are re-expressed once, here, where both paths are known.
  const fromDir = options.source ? dirname(resolve(options.source)) : null
  const logDir = options.out ? join(resolve(options.out), 'log') : null
  const move = (body: string): string => (fromDir && logDir ? rebaseLinks(body, fromDir, logDir) : body)

  const byDate = new Map<string, string[]>()
  for (const log of migration.logs) {
    const body = move(log.body)
    const block = log.heading ? `## ${log.heading}\n\n${body}`.trim() : body
    byDate.set(log.date, [...(byDate.get(log.date) ?? []), block])
  }
  for (const [date, bodies] of [...byDate].sort(([a], [b]) => a.localeCompare(b))) {
    files.push({
      path: `log/${date}.md`,
      text: [`# ${date}`, '', ...bodies.map((body) => `${body}\n`)].join('\n'),
    })
  }
  return files
}
