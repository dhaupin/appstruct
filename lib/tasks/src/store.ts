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

export const COLUMNS_V1 = ['id', 'title', 'status', 'owner', 'updated', 'links'] as const
/**
 * v2 adds `created` and `blocked_by`, and both earn their place.
 *
 * `created` because a board that cannot say when work arrived cannot answer how
 * long it has been open or blocked, and because a memory record that names no
 * creation time is not a record anyone can merge on. Rows written before v2 may
 * leave it empty; an empty one exports as an approximation, declared as such,
 * rather than as `updated` wearing a creation date's clothes.
 *
 * `blocked_by` because a key in `links` was doing two jobs - "this is the issue"
 * and "this is what stops me" - and a reader could not tell which. The column is
 * keys only; issues and pull requests stay in `links`.
 */
/**
 * A blocker is a key here, or a key in a sibling store (`vant:T009-PAY-11111`).
 * An orchestrator spanning repos has to be able to say "this waits on a row I
 * cannot see"; the store does not walk that edge, and `check` does not pretend
 * it can. An issue number is still not a blocker - that belongs in `links`.
 */
const isBlocker = (value: string): boolean => {
  if (parseKey(value)) return true
  const sibling = /^[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)?:(.+)$/.exec(value)
  return sibling !== null && parseKey(sibling[1]) !== null
}

export const COLUMNS_V2 = ['id', 'title', 'status', 'owner', 'created', 'updated', 'links', 'blocked_by'] as const
/** The shape this package writes when it has no other instruction. */
export const COLUMNS = COLUMNS_V1
export type LaneShape = 'v1' | 'v2'
export const shapeColumns = (shape: LaneShape): readonly string[] => (shape === 'v2' ? COLUMNS_V2 : COLUMNS_V1)

export interface Task {
  id: string
  lane: string
  title: string
  status: TaskStatus
  /** GitHub handle or agent name; empty when unowned. */
  owner: string
  /** `YYYY-MM-DD`, empty when not recorded. */
  updated: string
  /**
   * `YYYY-MM-DD`, empty for a row written before v2. Empty is a fact about the
   * record, not about the task: it says nobody wrote it down.
   */
  created?: string
  /** Space-separated refs: `#25`, `vant#809`, `dhaupin/appstruct#26`. */
  links: string[]
  /** Keys this row waits on. v2 only; `links` keeps issues and pull requests. */
  blockedBy?: string[]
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
  /** Which column set the file used, so a writer can keep it. */
  shape: LaneShape
}

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/**
 * A `YYYY-MM-DD` that is also a day somebody had.
 *
 * The shape alone accepts `2026-02-30` and `2026-13-45`, and `Date` rolls the
 * first over to March 2 rather than refusing it, so a row could carry a date no
 * calendar has and every gate would pass it. A real day survives the round trip.
 */
export const isRealDate = (value: string): boolean => {
  if (!DATE_RE.test(value)) return false
  const parsed = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

/**
 * Characters that must never reach a cell: C0 and C1 controls, and the Unicode
 * format characters that reorder or hide text. A title is printed to a terminal
 * by `list`/`show` and rendered by every docs site that shows the store, so an
 * escape sequence here is a terminal hijack, and a bidi override is a filename
 * that reads as one thing and is another. Tab is refused too: the cell is
 * already whitespace-normalised by the writer, so a tab is a sign of a paste.
 *
 * The list is the format characters, not only the ones in the C ranges: U+061C
 * is the Arabic letter mark and reorders like the overrides do, U+2028 and
 * U+2029 end a line in a renderer without ending one in the file, and U+00AD
 * and U+180E are invisible in a terminal. A cell that renders as something
 * other than what it holds is the same failure however it is spelled.
 */
const FORBIDDEN_CELL_RE =
  /[\u0000-\u001F\u007F-\u009F\u00AD\u061C\u180E\u200B-\u200F\u2028-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/

export const cellIsClean = (value: string): boolean => !FORBIDDEN_CELL_RE.test(value)

export const laneFileHeader = (lane: string, shape: LaneShape = 'v1'): string =>
  [
    `# ${lane}`,
    '',
    'One row per task. Column order is fixed and checked. `status` is one of',
    `${STATUSES.map((s) => `\`${s}\``).join(', ')}; \`links\` is space-separated`,
    'refs. What shipped belongs in `log/<date>.md`, not in a row.',
    ...(shape === 'v2'
      ? ['`created` is when the row arrived and may be empty for work older than the column;', '`blocked_by` holds keys only - a sibling store\'s key is `vant:T009-PAY-11111`, and an issue number belongs in `links`.']
      : []),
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

export function detectShape(text: string): LaneShape {
  const header = text.split('\n').find((line) => line.trim().startsWith('|') && /(^|\|)\s*id\s*\|/.test(line))
  if (!header) return 'v1'
  return cells(header).join('|') === COLUMNS_V2.join('|') ? 'v2' : 'v1'
}

/**
 * A key may sit in its own lane's file, or in it under a DECLARED tag.
 *
 * `SYN-SCALE` is the lane `SYN` plus the work `SCALE`, so a row keyed
 * `T0G2MM-SYN-SCALE-TVBTF` belongs in `SYN.md` when the store declares `SCALE`
 * (`tasks.config.json` -> `id.tags`). Undeclared, it is `wrong-lane` -- which is
 * also the net under a truncated nonce: `T052-PAY-EJ2D` reads as a key in lane
 * `PAY-EJ2D`, and `EJ2D` is not a tag anybody declared.
 */
function laneAccepts(lane: string, keyLane: string, tags: string[]): boolean {
  if (keyLane === lane) return true
  const prefix = `${lane}-`
  if (!keyLane.startsWith(prefix)) return false
  return tags.includes(keyLane.slice(prefix.length))
}

export function parseLane(lane: string, text: string, where = `labs/tasks/${lane}.md`, tags: string[] = []): ParsedLane {
  const problems: Problem[] = []
  const tasks: Task[] = []
  // A byte-order mark is what a Windows editor writes at the start of the file,
  // not a character anybody typed: left in place it fails the heading and hides
  // the table header, so a correctly written lane reads as broken.
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text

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

  const lines = source.split('\n')
  const heading = (lines.find((line) => /^#\s+/.test(line)) || '').replace(/^#\s+/, '').trim()
  if (!heading) problems.push({ code: 'bad-heading', where, message: `no "# ${lane}" heading` })
  else if (heading !== lane) {
    problems.push({ code: 'bad-heading', where, message: `heading "${heading}" does not match the file lane "${lane}"` })
  }

  const headerIndex = lines.findIndex((line) => line.trim().startsWith('|') && /(^|\|)\s*id\s*\|/.test(line))
  if (headerIndex < 0) {
    problems.push({
      code: 'bad-header',
      where,
      message: `no table header; expected | ${COLUMNS_V1.join(' | ')} | or | ${COLUMNS_V2.join(' | ')} |`,
    })
    return { lane, heading, tasks, problems, shape: 'v1' }
  }

  const header = cells(lines[headerIndex])
  const shape: LaneShape = header.join('|') === COLUMNS_V2.join('|') ? 'v2' : 'v1'
  const columns = shapeColumns(shape)
  if (header.join('|') !== columns.join('|')) {
    problems.push({
      code: 'bad-header',
      where: `${where}#L${headerIndex + 1}`,
      message: `header is | ${header.join(' | ')} |; expected | ${COLUMNS_V1.join(' | ')} | or | ${COLUMNS_V2.join(' | ')} |`,
    })
    return { lane, heading, tasks, problems, shape }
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

    if (row.length !== columns.length) {
      problems.push({ code: 'bad-row', where: at, message: `${row.length} cells; a ${shape} row has ${columns.length}` })
      continue
    }

    const [id, title, status, owner = '', ...rest] = row
    const [created = '', updated = '', links = '', blocked = ''] =
      shape === 'v2' ? rest : ['', ...rest]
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
    } else if (!laneAccepts(lane, key.lane, tags)) {
      problems.push({ code: 'wrong-lane', where: at, message: `${key.id} is a ${key.lane} key in the ${lane} file` })
    }
    if (!title) problems.push({ code: 'bad-title', where: at, message: 'empty title' })
    if (!(STATUSES as readonly string[]).includes(status)) {
      problems.push({ code: 'bad-status', where: at, message: `"${status}" is not one of ${STATUSES.join(', ')}` })
    }
    const when = dash(updated)
    const who = dash(owner)
    const since = dash(created)
    if (when && !isRealDate(when)) {
      problems.push({ code: 'bad-date', where: at, message: `"${when}" is not a real YYYY-MM-DD date` })
    }
    if (since && !isRealDate(since)) {
      problems.push({ code: 'bad-date', where: at, message: `created "${since}" is not a real YYYY-MM-DD date` })
    }
    if (since && when && since > when) {
      problems.push({ code: 'bad-date', where: at, message: `created ${since} is after updated ${when}` })
    }
    const blockedList = dash(blocked) ? dash(blocked).split(/\s+/).filter(Boolean) : []
    for (const key of blockedList) {
      if (!isBlocker(key)) {
        problems.push({
          code: 'bad-blocked-by',
          where: at,
          message: `blocked_by holds keys, and "${key}" is not one (a sibling store's key is vant:T009-PAY-11111)`,
        })
      }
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
      ...(shape === 'v2' ? { created: since, blockedBy: blockedList } : {}),
      links: linkList,
    })
  }

  return { lane, heading, tasks, problems, shape }
}

export function formatLane(lane: string, tasks: Task[], shape: LaneShape = 'v1'): string {
  const ordered = [...tasks].sort((a, b) => keyOrder(a.id, b.id))
  const columns = shapeColumns(shape)
  const rows = ordered.map((task) => {
    const values =
      shape === 'v2'
        ? [
            task.id,
            task.title,
            task.status,
            task.owner || '-',
            task.created || '-',
            task.updated || '-',
            task.links.length ? task.links.join(' ') : '-',
            task.blockedBy?.length ? task.blockedBy.join(' ') : '-',
          ]
        : [task.id, task.title, task.status, task.owner || '-', task.updated || '-', task.links.length ? task.links.join(' ') : '-']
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
    laneFileHeader(lane, shape),
    `| ${columns.join(' | ')} |`,
    `| ${columns.map(() => '---').join(' | ')} |`,
    ...rows.map((row) => `| ${row} |`),
    '',
  ].join('\n')
}

/**
 * Rewrite one lane file into v2, and say what it could not know.
 *
 * `created` cannot be invented: a v1 row never recorded when the work arrived,
 * and copying `updated` into it would put a last-touched date in a first-seen
 * column. So the column is written empty and counted, which is the honest answer
 * and the one a memory record has to declare when it exports.
 */
export function toV2(lane: string, text: string, where = `labs/tasks/${lane}.md`): { text: string; rows: number; missingCreated: number } {
  const parsed = parseLane(lane, text, where)
  const errors = parsed.problems.filter((problem) => problem.severity !== 'warning')
  if (errors.length) {
    throw new Error(`${where} has ${errors.length} problem(s) an upgrade cannot repair: ${errors[0].message} [${errors[0].code}]`)
  }
  return {
    text: formatLane(lane, parsed.tasks, 'v2'),
    rows: parsed.tasks.length,
    missingCreated: parsed.tasks.filter((task) => !task.created).length,
  }
}

export interface LaneInput {
  lane: string
  text: string
  /** Display path; `labs/tasks/<lane>.md` when absent. */
  where?: string
}

/** Every task in a set of lane files, plus every problem found while reading them. */
export function parseStore(files: LaneInput[], tags: string[] = []): { tasks: Task[]; problems: Problem[] } {
  const tasks: Task[] = []
  const problems: Problem[] = []
  for (const file of files) {
    const parsed = parseLane(file.lane, file.text, file.where ?? `labs/tasks/${file.lane}.md`, tags)
    tasks.push(...parsed.tasks)
    problems.push(...parsed.problems)
  }
  return { tasks, problems }
}
