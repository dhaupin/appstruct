/**
 * Store-level rules: the ones no single file can see.
 *
 * `parseLane` answers "is this file well formed". This answers "is this store
 * coherent" - the duplicate key, the number two lanes both claimed, the report
 * naming a task that does not exist. Those are the failures that survive a
 * careful reading of one file.
 */

import { rootLane, SHORT_KEY_RE, parseKey, scanKeys, type IdFamily, type NumbersPolicy } from './key.js'
import { detectShape, type LaneInput, type Problem, type Task, parseLane, parseStore } from './store.js'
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
  /** What the store says it reads. Rows in another family are a warning, not a refusal. */
  accepts?: IdFamily[]
  /** What the store mints, so `accepts` can stay silent about its own family. */
  family?: IdFamily
  /**
   * Store-level relation checks (a cycle, a block on nothing the board can see).
   * Off by default so the pure validator stays about one store's files; the
   * reader turns it on, because relations need every row at once.
   */
  relations?: boolean
  /** Lane tags the store declares; a key in `SYN-<TAG>` belongs in `SYN.md`. */
  tags?: string[]
}

export function validateStore(files: LaneInput[], options: ValidateOptions = {}): StoreReport {
  const numbers = options.numbers ?? 'global'
  const tags = options.tags ?? []
  const { tasks, problems } = parseStore(files, tags)

  // Duplicates and number claims are read from the **rows**, not from every key
  // the file mentions. A row's title cites the task it fixes, and a note cites
  // three more: mycelium's ledger names `T461-OPS-63WPQ` four times and lists it
  // once, and grading mentions as rows reported it as a duplicate three times.
  const seen = new Map<string, string>()
  const claimed = new Map<string, { id: string; lane: string }[]>()
  const legacy = new Set<string>()
  const numbered = new Set<string>()
  const edges: { link: string; where: string; id: string }[] = []

  for (const file of files) {
    const where = file.where ?? `labs/tasks/${file.lane}.md`
    const parsed = parseLane(file.lane, file.text, where, tags)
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
        numbered.add(`${key.lane}\u0000${key.number}`)
        const claim =
          numbers === 'lane' ? `${rootLane(key.lane)}\u0000${key.number}` : numbers === 'path' ? `${key.lane}\u0000${key.number}` : key.number
        const claims = claimed.get(claim) ?? []
        claimed.set(claim, [...claims, { id: key.id, lane: key.lane }])
      }
      for (const link of task.links) edges.push({ link, where, id: task.id })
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

  // Two shapes in one store is not an error - a lane migrates when its owner
  // gets to it - but it is worth one line, because a reader that keeps a file's
  // shape will keep both alive for as long as nobody looks.
  const shapes = new Map<string, number>()
  for (const file of files) shapes.set(detectShape(file.text), (shapes.get(detectShape(file.text)) ?? 0) + 1)
  if (shapes.size > 1) {
    const detail = [...shapes].map(([shape, count]) => `${count} ${shape}`).join(', ')
    problems.push({
      code: 'mixed-shape',
      where: 'labs/tasks',
      severity: 'warning',
      message: `lane files use both column sets (${detail}); run creadev-tasks upgrade --to v2 when the lanes are ready`,
    })
  }

  if (options.accepts) {
    const present = new Map<IdFamily, number>()
    for (const task of tasks) {
      const key = parseKey(task.id)
      if (key) present.set(key.family, (present.get(key.family) ?? 0) + 1)
    }
    // One problem per family, not per row: a store with 300 human keys owes one
    // decision, and 300 identical warnings is how a gate teaches people to skim.
    for (const [family, count] of [...present].sort()) {
      if (options.accepts.includes(family)) continue
      problems.push({
        code: 'undeclared-family',
        where: 'labs/tasks',
        severity: 'warning',
        message:
          `this store holds ${count} ${family} key(s) but id.accepts is ${options.accepts.join(', ')}; ` +
          `add "${family}" to id.accepts before 2027-06-01, when the tolerance ends and those rows stop reading`,
      })
    }
  }

  if (options.relations) problems.push(...relationProblems(tasks))

  // A link is an edge, not prose: a key in a lane this store owns has to land on
  // a row. A sibling repo's key (`vant:T009-PAY-11111`) is a reference rather
  // than a claim and is not graded, which is the same rule `validateReports`
  // applies. A warning rather than an error, because a renumbered key leaves a
  // trail that only a person can decide what to do with; `--strict` is how CI
  // asks for it to be fatal.
  const lanes = new Set(files.map((file) => file.lane))
  for (const edge of edges) {
    const key = parseKey(edge.link)
    if (!key || !lanes.has(key.lane)) continue
    if (seen.has(key.id)) continue
    if (key.number && numbered.has(`${key.lane}\u0000${key.number}`)) continue
    problems.push({
      code: 'dangling-link',
      where: edge.where,
      severity: 'warning',
      message: `${edge.id} links ${key.id}, which is not a row in any lane file; a link is an edge, so it has to land somewhere`,
    })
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
 * Cycles and blocks the board cannot see.
 *
 * A `links` cell may name a key, and that is the only way a row says "blocked by
 * that one" without a note nobody greps. So the relation is real and the store
 * can walk it: a loop means two tasks that will never start, and a `blocked` row
 * whose only blockers are issues is waiting on something no row describes.
 *
 * Both are read from the rows as written, not from a separate graph file - the
 * graph is a view, and a second copy of it is a second thing to drift.
 */
function relationProblems(tasks: Task[]): Problem[] {
  const known = new Map(tasks.map((task) => [task.id, task]))
  const lanes = new Set(tasks.map((task) => task.lane))
  const edges = new Map<string, string[]>()
  const namesAKey = new Set<string>()
  // `vant:T009-PAY-11111` names a key in a sibling store: a real blocker that
  // this store cannot walk, which is different from a row that names nothing.
  const keyOf = (link: string): ReturnType<typeof parseKey> => {
    const local = parseKey(link)
    if (local) return local
    const qualified = /^(?:[A-Za-z0-9_.-]+\/)?[A-Za-z0-9_.-]+:(.+)$/.exec(link)
    return qualified ? parseKey(qualified[1]) : null
  }
  const problems: Problem[] = []
  for (const task of tasks) {
    const out: string[] = []
    for (const link of task.links) {
      const key = keyOf(link)
      if (key) namesAKey.add(task.id)
      if (key && known.has(key.id)) out.push(key.id)
    }
    // `blocked_by` is the column that says this unambiguously; a key in `links`
    // still counts, because it was the only way to say it before v2 existed.
    for (const key of task.blockedBy ?? []) {
      namesAKey.add(task.id)
      if (known.has(key)) out.push(key)
      else if (parseKey(key) && lanes.has(parseKey(key)!.lane)) {
        // The key is ours - same lane namespace - and no row declares it, so the
        // block cannot ever lift. A sibling repo's key is a different thing: it is
        // elsewhere, and this store cannot say whether it resolves.
        problems.push({
          code: 'dangling-blocker',
          where: 'labs/tasks',
          severity: 'error',
          message: `${task.id} is blocked by ${key}, which no row declares`,
        })
      }
    }
    edges.set(task.id, out)
  }

  const reported = new Set<string>()
  for (const task of tasks) {
    if (edges.get(task.id)?.includes(task.id)) {
      const signature = task.id
      if (!reported.has(signature)) {
        reported.add(signature)
        problems.push({ code: 'cycle', where: 'labs/tasks', message: `${task.id} is blocked by itself` })
      }
    }
  }

  // Depth-first over three colours: grey means the node is on the current path,
  // so an edge back into grey is a loop and the path from it is the loop.
  const colour = new Map<string, 1 | 2>()
  const path: string[] = []
  const visit = (id: string): void => {
    colour.set(id, 1)
    path.push(id)
    for (const next of edges.get(id) ?? []) {
      const seen = colour.get(next)
      if (seen === 1) {
        const loop = [...path.slice(path.indexOf(next)), next]
        const signature = [...new Set(loop)].sort().join('\u0000')
        if (!reported.has(signature)) {
          reported.add(signature)
          problems.push({ code: 'cycle', where: 'labs/tasks', message: `blocked in a loop: ${loop.join(' -> ')}` })
        }
      } else if (seen === undefined) {
        visit(next)
      }
    }
    path.pop()
    colour.set(id, 2)
  }
  for (const id of known.keys()) if (colour.get(id) === undefined) visit(id)

  // A `blocked` row that names no key is waiting on the world, not on the board.
  // That is allowed - an upstream release is a real blocker - but it should be
  // said out loud once, so nobody reads `blocked` as "someone is on it".
  // A key in a sibling store cannot be walked, but it *is* a named blocker, so
  // only a row that names no key at all counts as waiting on the world.
  const external = tasks.filter((task) => task.status === 'blocked' && !namesAKey.has(task.id))
  if (external.length) {
    const sample = external.slice(0, 3).map((task) => task.id).join(', ')
    problems.push({
      code: 'external-blocker',
      where: 'labs/tasks',
      severity: 'warning',
      message:
        `${external.length} blocked row(s) name no key (${sample}${external.length > 3 ? ', ...' : ''}); ` +
        `the board cannot see what they wait on - cite the key, or say what it is in the log`,
    })
  }

  return problems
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
  // `cancelled` earns a column only when a lane has one, so a store that never
  // cancels keeps the same index byte for byte. Dropping it entirely was worse:
  // a lane of abandoned rows summed to zero and read as an empty lane.
  const statuses = ['todo', 'in progress', 'blocked', 'done']
  if (lanes.some((lane) => (report.counts[lane]?.cancelled ?? 0) > 0)) statuses.push('cancelled')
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
