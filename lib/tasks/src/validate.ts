/**
 * Store-level rules: the ones no single file can see.
 *
 * `parseLane` answers "is this file well formed". This answers "is this store
 * coherent" - the duplicate key, the number two lanes both claimed, the report
 * naming a task that does not exist. Those are the failures that survive a
 * careful reading of one file.
 */

import { rootLane, SHORT_KEY_RE, parseKey, scanKeys, type NumbersPolicy } from './key.js'
import { type LaneInput, type Problem, type Task, parseLane, parseStore } from './store.js'
import { type Reservation } from './reserved.js'

export interface StoreReport {
  tasks: Task[]
  problems: Problem[]
  /** Open work by lane, for the index and the CLI summary. */
  counts: Record<string, Record<string, number>>
}

export interface ValidateOptions {
  /**
   * `global` (default) means a number belongs to one task in the store; `lane`
   * means it belongs to one task in its lane. Adopters that have always been
   * lane-scoped - mycelium holds 29 numbers in two lanes each - cannot move to
   * `global` without renumbering keys that are already in branch names.
   */
  numbers?: NumbersPolicy
}

export function validateStore(files: LaneInput[], options: ValidateOptions = {}): StoreReport {
  const numbers = options.numbers ?? 'global'
  const { tasks, problems } = parseStore(files)

  // Duplicates and number claims are read from the **rows**, not from every key
  // the file mentions. A row's title cites the task it fixes, and a note cites
  // three more: mycelium's ledger names `T461-OPS-63WPQ` four times and lists it
  // once, and grading mentions as rows reported it as a duplicate three times.
  const seen = new Map<string, string>()
  const claimed = new Map<string, { id: string; lane: string }[]>()
  const legacy = new Set<string>()

  for (const file of files) {
    const where = file.where ?? `labs/tasks/${file.lane}.md`
    const parsed = parseLane(file.lane, file.text, where)
    for (const task of parsed.tasks) {
      const key = parseKey(task.id)
      if (!key) continue
      if (key.family === 'human') legacy.add(key.id)
      const first = seen.get(key.id)
      if (first) {
        problems.push({ code: 'duplicate-id', where, message: `${key.id} is also a row in ${first}` })
      } else {
        seen.set(key.id, where)
      }
      // Only a numbered key claims a number. A slot key carries a slot, and two
      // slot keys sharing one are peers, not a collision.
      if (key.family !== 'slot' && key.number) {
        const claim =
          numbers === 'lane' ? `${rootLane(key.lane)}\u0000${key.number}` : numbers === 'path' ? `${key.lane}\u0000${key.number}` : key.number
        const claims = claimed.get(claim) ?? []
        claimed.set(claim, [...claims, { id: key.id, lane: key.lane }])
      }
    }
    for (const short of file.text.match(SHORT_KEY_RE) ?? []) {
      problems.push({ code: 'short-key', where, message: `${short} needs a three-digit number, e.g. T052-...` })
    }
  }

  for (const [claim, entries] of [...claimed].sort(([a], [b]) => Number(a.split('\u0000').pop()) - Number(b.split('\u0000').pop()))) {
    const number = claim.split('\u0000').pop()
    // A number belongs to one task. Two keys sharing it - in one lane or across
    // two - means one was typed rather than minted, and the ordering it carries
    // is now a lie. Under `numbers: lane` the lane is part of the claim, so a
    // repeat across lanes is the policy working, not a collision.
    const ids = [...new Set(entries.map((entry) => entry.id))].sort()
    if (ids.length > 1) {
      const lanes = [...new Set(entries.map((entry) => entry.lane))].sort()
      problems.push({
        code: 'number-collision',
        where: 'labs/tasks',
        message:
          lanes.length > 1
            ? `T${number} is claimed by ${ids.join(' and ')}; numbers are global, so two lanes cannot share one`
            : `T${number} is claimed by ${ids.join(' and ')}; one number belongs to one task`,
      })
    }
  }

  if (legacy.size) {
    const sample = [...legacy].sort().slice(0, 3).join(', ')
    problems.push({
      code: 'legacy-key',
      where: 'labs/tasks',
      severity: 'warning',
      message: `${legacy.size} key(s) have no nonce (${sample}${legacy.size > 3 ? ', ...' : ''}); they stay valid, and a new row takes a nonce`,
    })
  }

  const counts: Record<string, Record<string, number>> = {}
  for (const task of tasks) {
    counts[task.lane] = counts[task.lane] ?? {}
    counts[task.lane][task.status] = (counts[task.lane][task.status] ?? 0) + 1
  }

  return { tasks, problems, counts }
}

/**
 * Reports name the task they were written for. A report that names a key no lane
 * file lists is a broken trail: either the task was renumbered or the report
 * cites work nobody allocated.
 *
 * A citation may drop the nonce: `T421-SQL` in a report and `T421-SQL-2K9VD` in
 * the row are the same task, and every mycelium report is named that way. A key
 * with no nonce therefore resolves against the number in its lane, and only a
 * number no row claims is unknown.
 *
 * A key in a lane this store does not have is a *reference*, not a claim: a
 * mycelium report cites `T316-SYN-P0QY8` because synmergia built the runtime it
 * describes, and a store that failed on that would fail on every sibling it
 * bridges. Only keys that belong to this store's lanes are graded.
 */
export function validateReports(reports: { where: string; text: string }[], tasks: Task[], lanes?: string[]): Problem[] {
  const known = new Set(tasks.map((task) => task.id))
  const numbered = new Set<string>()
  for (const task of tasks) {
    const key = parseKey(task.id)
    if (key?.number) numbered.add(`${key.lane}\u0000${key.number}`)
  }
  const owned = lanes === undefined ? null : new Set(lanes)
  const problems: Problem[] = []
  for (const report of reports) {
    for (const match of scanKeys(report.text)) {
      const key = parseKey(match)
      if (!key || known.has(key.id)) continue
      if (owned !== null && !owned.has(key.lane)) continue
      if (key.number && numbered.has(`${key.lane}\u0000${key.number}`)) continue
      problems.push({ code: 'unknown-report-key', where: report.where, message: `${key.id} is not listed in any lane file` })
    }
  }
  return problems
}

/**
 * Allocations that never became rows, and reservations a finished task left held.
 *
 * `held` is the normal state between `mint` and `add`, so an orphan is only
 * reported once it is old enough that the branch it named is gone. Both are
 * warnings: neither makes a store wrong, and a gate that fails on them teaches
 * people to stop reserving.
 */
export function validateReservations(
  reservations: Reservation[],
  tasks: Task[],
  options: { today?: string; maxAgeDays?: number } = {},
): Problem[] {
  const byId = new Map(tasks.map((task) => [task.id, task]))
  const maxAge = options.maxAgeDays ?? 14
  const problems: Problem[] = []
  for (const entry of reservations) {
    const task = byId.get(entry.id)
    if (entry.state === 'released') continue
    if (task && task.status === 'done') {
      problems.push({
        code: 'stale-reservation',
        where: 'labs/tasks/reserved.json',
        severity: 'warning',
        message: `${entry.id} is done but its reservation is still held; release it or drop the entry`,
      })
      continue
    }
    if (task || options.today === undefined) continue
    const age = Math.floor((Date.parse(`${options.today}T00:00:00Z`) - Date.parse(`${entry.at}T00:00:00Z`)) / 86_400_000)
    if (age > maxAge) {
      problems.push({
        code: 'orphan-reservation',
        where: 'labs/tasks/reserved.json',
        severity: 'warning',
        message: `${entry.id} was reserved ${entry.at} (${age} days) and never got a row; add it with --key or release it`,
      })
    }
  }
  return problems
}

/**
 * The index is a receipt for the rows. If it does not match what the rows render
 * to, a row moved and the index did not - and the next reader trusts the summary.
 *
 * A warning, not an error: two branches that each refresh it conflict on it, and
 * `fmt` repairs it in one command. A gate that fails on a derived file fails on
 * every merge for a reason the merge did not cause. `check --strict` is how CI
 * asks for it to be fatal.
 */
export function validateIndex(report: StoreReport, lanes: string[], actual: string | null): Problem[] {
  if (actual === null) {
    return [{ code: 'stale-index', where: 'README.md', severity: 'warning', message: 'no index; run creadev-tasks index' }]
  }
  if (actual !== renderIndex(report, lanes)) {
    return [{ code: 'stale-index', where: 'README.md', severity: 'warning', message: 'the index does not match the rows; run creadev-tasks fmt' }]
  }
  return []
}

/** The generated index: the whole store in one page, without the hot spot of a shared table. */
export function renderIndex(report: StoreReport, lanes: string[]): string {
  const statuses = ['todo', 'in progress', 'blocked', 'done']
  const rows = lanes.map((lane) => {
    const counts = report.counts[lane] ?? {}
    const open = (counts.todo ?? 0) + (counts['in progress'] ?? 0) + (counts.blocked ?? 0)
    return [lane, ...statuses.map((status) => String(counts[status] ?? 0)), String(open)]
  })
  return [
    '# Tasks',
    '',
    'Generated by `@creadev.org/tasks`. Do not edit: `creadev-tasks index` rewrites it.',
    '',
    'Each lane is a file with its own table and its own diff. Session notes go in',
    '`log/<date>.md`, which is the only part that grows by append.',
    '',
    '## Lanes',
    '',
    `| lane | ${statuses.join(' | ')} | open |`,
    `| ${['---', ...statuses.map(() => '---'), '---'].join(' | ')} |`,
    ...rows.map((row) => `| ${row.join(' | ')} |`),
    '',
  ].join('\n')
}
