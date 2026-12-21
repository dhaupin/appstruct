/**
 * `labs/TASKS.md` in, lane files out.
 *
 * The old file is one table with a free-text last column, which is why every
 * branch that shipped anything edited the same line and conflicted. The note
 * column is the valuable half of it, so it is not dropped: it moves to the
 * dated log, where an append is the natural operation. A row keeps the task,
 * its status and nothing else.
 */

import { type Task, type TaskStatus, STATUSES, formatLane } from './store.js'

export interface MigratedLog {
  date: string
  body: string
}

export interface Migration {
  lanes: Record<string, Task[]>
  logs: MigratedLog[]
  /** Problems worth a human's attention: rows whose lane cannot be inferred, odd statuses. */
  problems: string[]
}

const SECTION_RE = /^##\s+(?:Session\s+)?(\d{4}-\d{2}-\d{2})\s*$/
const ANY_SECTION_RE = /^##\s+(.+?)\s*$/
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/** `In progress`, `IN-PROGRESS`, `wip` and `done ✅` all mean one of four things. */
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
    'in progress': 'in progress',
    inprogress: 'in progress',
    wip: 'in progress',
    doing: 'in progress',
    blocked: 'blocked',
    waiting: 'blocked',
    done: 'done',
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
  if (!DATE_RE.test(runDate)) throw new Error(`tasks: runDate must be YYYY-MM-DD, got "${runDate}"`)

  const lanes: Record<string, Task[]> = {}
  const logs: MigratedLog[] = []
  const problems: string[] = []
  const carried: string[] = []

  let section: MigratedLog | null = null
  let heading: string | null = null
  let buffer: string[] = []

  const flush = () => {
    if (section) {
      const body = buffer.join('\n').trim()
      if (body) logs.push({ date: section.date, body })
    } else if (heading) {
      // Undated section: keep it, under the day the migration ran.
      const body = buffer.join('\n').trim()
      if (body) logs.push({ date: runDate, body: `## ${heading}\n\n${body}` })
    }
    section = null
    heading = null
    buffer = []
  }

  for (const line of text.split('\n')) {
    const dated = SECTION_RE.exec(line)
    if (dated) {
      flush()
      section = { date: dated[1], body: '' }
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
      continue
    }

    const row = cells(line)
    const key = row[0] ?? ''
    if (!/^T\d{3,}-[A-Z][A-Z0-9]{1,11}-[0-9A-HJKMNP-TV-Z]{5}$/.test(key)) {
      // Header, separator and prose tables fall through here.
      if (section || heading) buffer.push(line)
      continue
    }

    const lane = key.split('-')[1]
    const title = row[1] ?? ''
    const status = normaliseStatus(row[2] ?? '')
    if (!status) {
      problems.push(`${key}: status "${row[2]}" is not one of ${STATUSES.join(', ')} - recorded as todo`)
    }
    const notes = row.slice(3).join(' | ').trim()
    if (notes && notes !== '-') carried.push(`- **${key}** ${notes}`)

    lanes[lane] = lanes[lane] ?? []
    if (lanes[lane].some((task) => task.id === key)) {
      problems.push(`${key}: listed twice; the second row was dropped`)
      continue
    }
    lanes[lane].push({
      id: key,
      lane,
      title: title.replace(/\s+/g, ' ').trim(),
      status: status ?? 'todo',
      owner: '',
      updated: '',
      links: [],
    })
  }
  flush()

  if (carried.length) {
    logs.push({
      date: runDate,
      body: ['Notes carried out of the old table, one line per task:', '', ...carried].join('\n'),
    })
  }

  return { lanes, logs, problems }
}

/** The files a migration writes, ready to commit. */
export function migrationFiles(migration: Migration): { path: string; text: string }[] {
  const files: { path: string; text: string }[] = []
  for (const lane of Object.keys(migration.lanes).sort()) {
    files.push({ path: `${lane}.md`, text: formatLane(lane, migration.lanes[lane]) })
  }

  const byDate = new Map<string, string[]>()
  for (const log of migration.logs) {
    byDate.set(log.date, [...(byDate.get(log.date) ?? []), log.body])
  }
  for (const [date, bodies] of [...byDate].sort(([a], [b]) => a.localeCompare(b))) {
    files.push({
      path: `log/${date}.md`,
      text: [`# ${date}`, '', ...bodies.map((body) => `${body}\n`)].join('\n'),
    })
  }
  return files
}
