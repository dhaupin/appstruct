/**
 * The edits a person actually makes: add a row, move a row, append a log entry.
 *
 * These are pure functions over `Task[]` and strings, so the CLI is a thin shell
 * and every rule is testable without a filesystem. They exist because the first
 * two adopters hand-wrote rows, and hand-writing rows is how one lane got two
 * `T001`s: nothing in the format stops you, and nothing in a careful reading
 * shows it.
 */

import { mintDiffKeys, mintKeys, parseKey, type IdFamily } from './key.js'
import { DATE_RE, LINK_RE, STATUSES, type Task, type TaskStatus } from './store.js'

export interface AddInput {
  lane: string
  title: string
  status?: TaskStatus
  owner?: string
  updated?: string
  links?: string[]
  /** Every key already in the store, so the mint cannot collide with another lane. */
  existing: Iterable<string>
  /** Which id family to mint. Omitted means serial, the pre-existing behaviour. */
  id?: { mode: IdFamily; epoch?: string; now?: Date; nonce?: () => string }
}

export interface Update {
  title?: string
  status?: TaskStatus
  owner?: string
  updated?: string
  /** Replaces the list; `[].concat(old)` is the caller's job to build a union. */
  links?: string[]
}

// A pipe splits the cell and a newline ends the row, and the table has no escape
// for either - so refuse both here, where the message can name the field, rather
// than in `formatLane`, where it can only name the string.
const cleanCell = (value: string, field: string): string => {
  const trimmed = value.trim()
  if (trimmed.includes('|')) throw new Error(`a ${field} cannot contain "|": the table has no escape for it`)
  if (trimmed.includes('\n')) throw new Error(`a ${field} is one line`)
  return trimmed
}

const cleanTitle = (title: string): string => {
  const cleaned = cleanCell(title, 'title')
  if (!cleaned) throw new Error('a task needs a title')
  return cleaned
}

const cleanStatus = (status: string | undefined, fallback: TaskStatus): TaskStatus => {
  if (status === undefined) return fallback
  if (!(STATUSES as readonly string[]).includes(status)) {
    throw new Error(`"${status}" is not one of ${STATUSES.join(', ')}`)
  }
  return status as TaskStatus
}

const cleanDate = (date: string | undefined): string => {
  if (date === undefined || date === '') return ''
  if (!DATE_RE.test(date)) throw new Error(`"${date}" is not YYYY-MM-DD`)
  return date
}

const cleanLinks = (links: string[] | undefined): string[] => {
  const list = (links ?? []).map((link) => link.trim()).filter(Boolean)
  for (const link of list) {
    if (!LINK_RE.test(link)) throw new Error(`"${link}" is not a ref like #25, vant#809 or dhaupin/appstruct#26`)
  }
  return [...new Set(list)]
}

export function addTask(tasks: Task[], input: AddInput): { task: Task; tasks: Task[] } {
  const title = cleanTitle(input.title)
  const status = cleanStatus(input.status, 'todo')
  const existing = new Set(input.existing)
  const [id] =
    input.id?.mode === 'diff'
      ? mintDiffKeys(input.lane, existing, { epoch: input.id.epoch, now: input.id.now, nonce: input.id.nonce })
      : mintKeys(input.lane, existing, { count: 1, nonce: input.id?.nonce })
  const task: Task = {
    id,
    lane: input.lane,
    title,
    status,
    owner: cleanCell(input.owner ?? '', 'owner'),
    updated: cleanDate(input.updated),
    links: cleanLinks(input.links),
  }
  return { task, tasks: [...tasks, task] }
}

export function updateTask(tasks: Task[], id: string, patch: Update): { task: Task; tasks: Task[] } {
  const index = tasks.findIndex((task) => task.id === id)
  if (index < 0) throw new Error(`no task ${id} in this lane`)
  const before = tasks[index]
  const task: Task = {
    ...before,
    title: patch.title === undefined ? before.title : cleanTitle(patch.title),
    status: cleanStatus(patch.status, before.status),
    owner: patch.owner === undefined ? before.owner : cleanCell(patch.owner, 'owner'),
    updated: patch.updated === undefined ? before.updated : cleanDate(patch.updated),
    links: patch.links === undefined ? before.links : cleanLinks(patch.links),
  }
  const next = [...tasks]
  next[index] = task
  return { task, tasks: next }
}

/** The number half of a key, so a caller can sort or compare without re-parsing. */
export const taskNumber = (task: Task): number => Number(parseKey(task.id)?.number ?? 0)

export interface LogEntry {
  /** `## <heading>` above the entry; omitted for a bare paragraph. */
  heading?: string
  body: string
}

/**
 * Append one entry to `log/<date>.md`.
 *
 * Existing content is never rewritten: the log is the one file that only grows,
 * which is what lets two sessions add to the same date without touching a line
 * the other wrote.
 */
export function appendLog(existing: string | null, date: string, entry: LogEntry): string {
  if (!DATE_RE.test(date)) throw new Error(`"${date}" is not YYYY-MM-DD`)
  const body = entry.body.trim()
  if (!body) throw new Error('a log entry needs a body')
  if (body.startsWith('#')) throw new Error('the body is prose; use --title for the heading')
  const block = entry.heading ? `## ${entry.heading.trim()}\n\n${body}\n` : `${body}\n`
  if (existing === null || existing.trim() === '') return `# ${date}\n\n${block}`
  if (!existing.split('\n').some((line) => line.trim() === `# ${date}`)) {
    throw new Error(`the log file for ${date} has no "# ${date}" heading`)
  }
  const separator = existing.endsWith('\n\n') ? '' : existing.endsWith('\n') ? '\n' : '\n\n'
  return `${existing}${separator}${block}`
}
