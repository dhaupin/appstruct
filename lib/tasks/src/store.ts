/**
 * The lane file: `labs/tasks/<LANE>.md`.
 *
 * One file per lane, one table per file, a fixed column order. The fixed order
 * is the point: a parser that guesses which column is which turns a misplaced
 * pipe into a silently wrong status, and a wrong status is the one thing this
 * file exists to get right.
 */

import { LANE_PATH_RE, LINK_RE, isAmbiguousLane, isLink, keyOrder, parseKey } from './key.js'

export { LINK_RE }

/**
 * `cancelled` is a tombstone, not a deletion: the row keeps its key because the
 * key is cited in branch names and logs, and a store that forgets a cancelled
 * task hands its number out again. It is not `done` either - nothing was built -
 * so counts and reports can tell abandonment from completion.
 */
export const STATUSES = ['todo', 'in progress', 'blocked', 'cancelled', 'done'] as const
export type TaskStatus = (typeof STATUSES)[number]

export const COLUMNS = ['id', 'title', 'status', 'owner', 'updated', 'links'] as const

export interface Task {
  id: string
  lane: string
  title: string
  status: TaskStatus
  /** GitHub handle or agent name; empty when unowned. */
  owner: string
  /** `YYYY-MM-DD`, empty when not recorded. */
  updated: string
  /** Space-separated refs: `#25`, `vant#809`, `dhaupin/appstruct#26`. */
  links: string[]
}

export interface Problem {
  /** Stable machine code: `bad-status`, `duplicate-id`, ... */
  code: string
  /** Where it is, e.g. `labs/tasks/PAY.md` or `labs/tasks/PAY.md#L14`. */
  where: string
  message: string
  /**
   * `error` fails `check`; `warning` is reported and passes unless `--strict`.
   * A warning is for a store that is *correct but owes a decision*: a stale
   * generated index that any `fmt` repairs, or a legacy key that cannot be
   * renumbered because a branch already cites it.
   */
  severity?: 'error' | 'warning'
}

/** True unless the problem is explicitly a warning. */
export const isError = (problem: Problem): boolean => problem.severity !== 'warning'

export interface ParsedLane {
  lane: string
  heading: string
  tasks: Task[]
  problems: Problem[]
}

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/**
 * Characters that must never reach a cell: C0 and C1 controls, and the Unicode
 * format characters that reorder or hide text. A title is printed to a terminal
 * by `list`/`show` and rendered by every docs site that shows the store, so an
 * escape sequence here is a terminal hijack, and a bidi override is a filename
 * that reads as one thing and is another. Tab is refused too: the cell is
 * already whitespace-normalised by the writer, so a tab is a sign of a paste.
 */
const FORBIDDEN_CELL_RE = /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/

export const cellIsClean = (value: string): boolean => !FORBIDDEN_CELL_RE.test(value)

export const laneFileHeader = (lane: string): string =>
  [
    `# ${lane}`,
    '',
    'One row per task. Column order is fixed and checked. `status` is one of',
    `${STATUSES.map((s) => `\`${s}\``).join(', ')}; \`links\` is space-separated`,
    'refs. What shipped belongs in `log/<date>.md`, not in a row.',
    '',
  ].join('\n')

const cells = (line: string): string[] =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim())

const isSeparator = (line: string): boolean => /^\|?[\s:|-]+\|?$/.test(line.trim()) && line.includes('-')

export function parseLane(lane: string, text: string, where = `labs/tasks/${lane}.md`): ParsedLane {
  const problems: Problem[] = []
  const tasks: Task[] = []

  if (!LANE_PATH_RE.test(lane)) {
    problems.push({ code: 'bad-lane-name', where, message: `lane "${lane}" must match ${LANE_PATH_RE}` })
  } else if (isAmbiguousLane(lane)) {
    // A lane whose last segment is nonce-shaped cannot be read back: every key in
    // it would parse as a key in its parent lane with that nonce.
    problems.push({
      code: 'ambiguous-lane',
      where,
      message: `lane "${lane}" ends in a five-character base32 segment, which the reader takes for a nonce; rename the last segment`,
    })
  }

  const lines = text.split('\n')
  const heading = (lines.find((line) => /^#\s+/.test(line)) || '').replace(/^#\s+/, '').trim()
  if (!heading) problems.push({ code: 'bad-heading', where, message: `no "# ${lane}" heading` })
  else if (heading !== lane) {
    problems.push({ code: 'bad-heading', where, message: `heading "${heading}" does not match the file lane "${lane}"` })
  }

  const headerIndex = lines.findIndex((line) => line.trim().startsWith('|') && /(^|\|)\s*id\s*\|/.test(line))
  if (headerIndex < 0) {
    problems.push({ code: 'bad-header', where, message: `no table header; expected | ${COLUMNS.join(' | ')} |` })
    return { lane, heading, tasks, problems }
  }

  const header = cells(lines[headerIndex])
  if (header.join('|') !== COLUMNS.join('|')) {
    problems.push({
      code: 'bad-header',
      where: `${where}#L${headerIndex + 1}`,
      message: `header is | ${header.join(' | ')} |; expected | ${COLUMNS.join(' | ')} |`,
    })
    return { lane, heading, tasks, problems }
  }

  if (!isSeparator(lines[headerIndex + 1] ?? '')) {
    problems.push({ code: 'bad-separator', where: `${where}#L${headerIndex + 2}`, message: 'no separator row under the header' })
  }

  let previousKey = ''
  for (let i = headerIndex + 2; i < lines.length; i++) {
    const line = lines[i]
    if (!line.trim().startsWith('|')) continue
    const at = `${where}#L${i + 1}`
    const row = cells(line)

    if (row.length !== COLUMNS.length) {
      problems.push({ code: 'bad-row', where: at, message: `${row.length} cells; every row has ${COLUMNS.length}` })
      continue
    }

    const [id, title, status, owner = '', updated = '', links = ''] = row
    const dash = (value: string): string => (value.trim() === '-' ? '' : value.trim())
    for (const value of row) {
      if (!cellIsClean(value)) {
        problems.push({
          code: 'control-char',
          where: at,
          message: 'a cell holds a control or bidi character; strip it (it renders as an escape or a reordering)',
        })
        break
      }
    }
    const key = parseKey(id)
    if (!key) {
      problems.push({ code: 'bad-id', where: at, message: `"${id}" is not a task key (T052-PAY-EJ2DK)` })
    } else if (key.lane !== lane) {
      problems.push({ code: 'wrong-lane', where: at, message: `${key.id} is a ${key.lane} key in the ${lane} file` })
    }
    if (!title) problems.push({ code: 'bad-title', where: at, message: 'empty title' })
    if (!(STATUSES as readonly string[]).includes(status)) {
      problems.push({ code: 'bad-status', where: at, message: `"${status}" is not one of ${STATUSES.join(', ')}` })
    }
    const when = dash(updated)
    const who = dash(owner)
    if (when && !DATE_RE.test(when)) {
      problems.push({ code: 'bad-date', where: at, message: `"${when}" is not YYYY-MM-DD` })
    }
    const linkList = dash(links) ? dash(links).split(/\s+/).filter(Boolean) : []
    for (const link of linkList) {
      if (!isLink(link)) {
        problems.push({
          code: 'bad-link',
          where: at,
          message: `"${link}" is not a ref like #25, vant#809, dhaupin/appstruct#26, T052-PAY-EJ2DK or vant:T052-PAY-EJ2DK`,
        })
      }
    }

    const order = keyOrder(id, previousKey)
    if (previousKey && order < 0) {
      problems.push({ code: 'row-order', where: at, message: `${id} is out of order; run creadev-tasks fmt` })
    }
    previousKey = id
    tasks.push({
      id,
      lane,
      title,
      status: status as TaskStatus,
      owner: who,
      updated: when,
      links: linkList,
    })
  }

  return { lane, heading, tasks, problems }
}

export function formatLane(lane: string, tasks: Task[]): string {
  const ordered = [...tasks].sort((a, b) => keyOrder(a.id, b.id))
  const rows = ordered.map((task) => {
    const values = [task.id, task.title, task.status, task.owner || '-', task.updated || '-', task.links.length ? task.links.join(' ') : '-']
    // A pipe or a newline in a cell cannot round-trip: the parser splits on the
    // first and the row ends at the second. Refuse rather than emit a row that
    // will fail to read back.
    for (const cell of values) {
      if (cell.includes('|') || cell.includes('\n')) throw new Error(`cannot format "${cell}": a cell holds no "|" and no newline`)
      if (!cellIsClean(cell)) throw new Error(`cannot format "${cell}": a cell holds a control or bidi character`)
    }
    return values.join(' | ')
  })
  return [
    laneFileHeader(lane),
    `| ${COLUMNS.join(' | ')} |`,
    `| ${COLUMNS.map(() => '---').join(' | ')} |`,
    ...rows.map((row) => `| ${row} |`),
    '',
  ].join('\n')
}

export interface LaneInput {
  lane: string
  text: string
  /** Display path; `labs/tasks/<lane>.md` when absent. */
  where?: string
}

/** Every task in a set of lane files, plus every problem found while reading them. */
export function parseStore(files: LaneInput[]): { tasks: Task[]; problems: Problem[] } {
  const tasks: Task[] = []
  const problems: Problem[] = []
  for (const file of files) {
    const parsed = parseLane(file.lane, file.text, file.where ?? `labs/tasks/${file.lane}.md`)
    tasks.push(...parsed.tasks)
    problems.push(...parsed.problems)
  }
  return { tasks, problems }
}
