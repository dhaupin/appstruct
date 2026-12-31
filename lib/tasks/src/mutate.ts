/**
 * The edits a person actually makes: add a row, move a row, append a log entry.
 *
 * These are pure functions over `Task[]` and strings, so the CLI is a thin shell
 * and every rule is testable without a filesystem. They exist because the first
 * two adopters hand-wrote rows, and hand-writing rows is how one lane got two
 * `T001`s: nothing in the format stops you, and nothing in a careful reading
 * shows it.
 */

import { isLink, mintKeys, mintSlotKeys, parseKey, type IdFamily, type NumbersPolicy } from './key.js'
import { STATUSES, cellIsClean, isRealDate, type Task, type TaskStatus } from './store.js'

export interface AddInput {
  lane: string
  title: string
  status?: TaskStatus
  owner?: string
  updated?: string
  links?: string[]
  /** Every key already taken - rows, allocations - so a mint cannot reuse a number. */
  existing: Iterable<string>
  /** The keys that already have a row; defaults to `existing`. A reserved key is taken but not a row. */
  taken?: Iterable<string>
  /** Which id family to mint. Omitted means serial, the pre-existing behaviour. */
  id?: { family: IdFamily; epoch?: string; now?: Date; nonce?: () => string; numbers?: NumbersPolicy }
  created?: string
  blockedBy?: string[]
  /**
   * A key allocated earlier (`creadev-tasks mint`), adopted instead of minting.
   * This is the only way to honour "the key goes in the branch name before the
   * work starts" without the counter racing: `mint` writes the reservation, and
   * the row arrives later under the same key.
   */
  key?: string
}

/**
 * `blocked_by` holds keys only. An issue number in it would look like a blocker
 * the store can walk and cannot, so it is refused rather than stored.
 */
const cleanBlockedBy = (keys: string[]): string[] => {
  const out: string[] = []
  for (const raw of keys) {
    const value = raw.trim()
    if (!value) continue
    if (!parseKey(value)) throw new Error(`blocked_by holds keys, and "${value}" is not one (T052-PAY-EJ2DK)`)
    if (!out.includes(value)) out.push(value)
  }
  return out
}

export interface Update {
  title?: string
  status?: TaskStatus
  owner?: string
  updated?: string
  /** Replaces the list; `[].concat(old)` is the caller's job to build a union. */
  links?: string[]
  blockedBy?: string[]
}

// A pipe splits the cell and a newline ends the row, and the table has no escape
// for either - so refuse both here, where the message can name the field, rather
// than in `formatLane`, where it can only name the string.
const cleanCell = (value: string, field: string): string => {
  const trimmed = value.trim()
  if (trimmed.includes('|')) throw new Error(`a ${field} cannot contain "|": the table has no escape for it`)
  if (trimmed.includes('\n')) throw new Error(`a ${field} is one line`)
  // A control or bidi character is not a typo to be quietly stripped: the same
  // string is printed by `list` and rendered by the docs site, so an escape
  // sequence is a terminal hijack and a bidi override is a filename that reads
  // as something else. Refusing by name is the only honest answer.
  if (!cellIsClean(trimmed)) {
    throw new Error(
      `a ${field} holds a control or bidi character, or one that renders invisibly (U+0000-U+001F, U+007F-U+009F, U+00AD, U+061C, U+180E, U+200B-U+200F, U+2028-U+202E, U+2060-U+2069, U+FEFF)`,
    )
  }
  return trimmed
}

const cleanOwner = (owner: string): string => {
  const who = cleanCell(owner, 'owner')
  // `-` is what the table writes for "nobody", so an owner of `-` reads back as
  // empty. A claim that vanishes on the next read is worse than a refusal.
  if (who === '-') throw new Error('an owner cannot be "-": the table writes "-" for an empty owner')
  return who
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
  if (!isRealDate(date)) throw new Error(`"${date}" is not a real YYYY-MM-DD date`)
  return date
}

const cleanLinks = (links: string[] | undefined): string[] => {
  const list = (links ?? []).map((link) => link.trim()).filter(Boolean)
  for (const link of list) {
    if (!isLink(link)) {
      throw new Error(`"${link}" is not a ref like #25, vant#809, dhaupin/appstruct#26, T052-PAY-EJ2DK or vant:T052-PAY-EJ2DK`)
    }
  }
  return [...new Set(list)]
}

/**
 * The mode a store is actually in, checked against the keys it holds.
 *
 * A store with diff keys and no config would mint `T001` next to `T0FW24`, and a
 * store whose config says serial while its rows are diff keys would mint from a
 * counter nobody is watching. Both are the same mistake - the config drifted
 * from the rows - so it is refused by name with the fix, rather than answered
 * with a key that looks fine until `check` refuses the file.
 */
const assertFamilyMatches = (family: IdFamily, existing: Iterable<string>): void => {
  if (family === 'slot') return
  const slot = [...existing].find((value) => parseKey(value)?.family === 'slot')
  if (slot) {
    throw new Error(
      `this store holds slot keys (${slot}); minting ${family} would restart a counter beside them. Set {"id":{"family":"slot"}} in tasks.config.json`,
    )
  }
}

export function addTask(tasks: Task[], input: AddInput): { task: Task; tasks: Task[] } {
  const title = cleanTitle(input.title)
  const status = cleanStatus(input.status, 'todo')
  const existing = new Set(input.existing)
  const taken = new Set(input.taken ?? input.existing)
  const family = input.id?.family ?? 'serial'
  let id: string
  if (input.key !== undefined) {
    const key = parseKey(input.key)
    if (!key) throw new Error(`"${input.key}" is not a task key`)
    if (key.lane !== input.lane) throw new Error(`${key.id} is a ${key.lane} key; this row is in ${input.lane}`)
    if (taken.has(key.id)) throw new Error(`${key.id} is already in the store`)
    id = key.id
  } else {
    assertFamilyMatches(family, existing)
    const [minted] =
      family === 'slot'
        ? mintSlotKeys(input.lane, existing, { epoch: input.id?.epoch, now: input.id?.now, nonce: input.id?.nonce })
        : mintKeys(input.lane, existing, { count: 1, nonce: input.id?.nonce, numbers: input.id?.numbers, family })
    id = minted
  }
  const task: Task = {
    id,
    lane: input.lane,
    title,
    status,
    owner: cleanOwner(input.owner ?? ''),
    updated: cleanDate(input.updated),
    ...(input.created === undefined ? {} : { created: cleanDate(input.created) }),
    links: cleanLinks(input.links),
    ...(input.blockedBy === undefined ? {} : { blockedBy: cleanBlockedBy(input.blockedBy) }),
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
    owner: patch.owner === undefined ? before.owner : cleanOwner(patch.owner),
    updated: patch.updated === undefined ? before.updated : cleanDate(patch.updated),
    links: patch.links === undefined ? before.links : cleanLinks(patch.links),
    blockedBy: patch.blockedBy === undefined ? before.blockedBy : cleanBlockedBy(patch.blockedBy),
  }
  const next = [...tasks]
  next[index] = task
  return { task, tasks: next }
}

/** The number half of a key, so a caller can sort or compare without re-parsing. */
export const taskNumber = (task: Task): number => Number(parseKey(task.id)?.number ?? 0)

/**
 * Take a task, or say who has it.
 *
 * Four agents reading one `todo` row is the failure this prevents: both start,
 * both write a row, and the second merge is the one that discovers it. `claim`
 * is a refusal, not a lock - a process cannot hold a file across a branch - so
 * it is honest about what it is: the row says who is on it, and a second claim
 * of the same row by someone else is refused unless `--force`, which is the
 * "I am taking this over" gesture and leaves the previous owner in the log.
 */
export function claimTask(
  tasks: Task[],
  id: string,
  owner: string,
  options: { force?: boolean; updated?: string } = {},
): { task: Task; tasks: Task[]; previousOwner: string } {
  const index = tasks.findIndex((task) => task.id === id)
  if (index < 0) throw new Error(`no task ${id} in this lane`)
  const before = tasks[index]
  const who = cleanOwner(owner)
  if (!who) throw new Error('a claim needs an owner')
  // `done` and `cancelled` are both closed, and a claim is the one write that
  // would open either one silently: the row would come back `in progress` with
  // a new owner and nothing recording that somebody reopened it.
  if (before.status === 'done') throw new Error(`${id} is done; reopen it with "set --status todo" before claiming`)
  if (before.status === 'cancelled') throw new Error(`${id} is cancelled; reopen it with "set --status todo" before claiming`)
  if (before.owner && before.owner !== who && !options.force) {
    throw new Error(`${id} is held by ${before.owner}; pass --force to take it over`)
  }
  const task: Task = { ...before, owner: who, status: 'in progress', updated: cleanDate(options.updated) || before.updated }
  const next = [...tasks]
  next[index] = task
  return { task, tasks: next, previousOwner: before.owner }
}

/**
 * Drop the owner and leave the status alone: releasing is not finishing.
 *
 * A row nobody holds is not an error - a cleanup script that requeues every row
 * a dead runner touched will meet rows it never held, and failing there stops
 * the pass halfway. It is not a success either, so `released` says which it was
 * and the caller can say so; the row is left byte-identical when there was
 * nothing to release.
 */
export function releaseTask(
  tasks: Task[],
  id: string,
  options: { updated?: string } = {},
): { task: Task; tasks: Task[]; released: boolean } {
  const index = tasks.findIndex((task) => task.id === id)
  if (index < 0) throw new Error(`no task ${id} in this lane`)
  const before = tasks[index]
  const released = before.owner !== ''
  if (!released) return { task: before, tasks, released }
  const task: Task = { ...before, owner: '', updated: cleanDate(options.updated) || before.updated }
  const next = [...tasks]
  next[index] = task
  return { task, tasks: next, released }
}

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
  if (!isRealDate(date)) throw new Error(`"${date}" is not a real YYYY-MM-DD date`)
  const body = entry.body.trim()
  if (!body) throw new Error('a log entry needs a body')
  if (body.startsWith('#')) throw new Error('the body is prose; use --title for the heading')
  // A heading is the line above the prose. A newline in it writes a second line
  // into the file and splits one entry into two.
  if (entry.heading && /[\r\n]/.test(entry.heading)) throw new Error('a log heading is one line')
  const block = entry.heading ? `## ${entry.heading.trim()}\n\n${body}\n` : `${body}\n`
  if (existing === null || existing.trim() === '') return `# ${date}\n\n${block}`
  if (!existing.split('\n').some((line) => line.trim() === `# ${date}`)) {
    throw new Error(`the log file for ${date} has no "# ${date}" heading`)
  }
  const separator = existing.endsWith('\n\n') ? '' : existing.endsWith('\n') ? '\n' : '\n\n'
  return `${existing}${separator}${block}`
}
