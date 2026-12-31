/**
 * What an orchestrator asks: which rows can start now, and which are waiting.
 *
 * `check` already walks the relations to find cycles and dangling blockers, but
 * that is a verdict on the store, not a selection. An orchestrator that reads
 * `list --json` and decides for itself what "ready" means is a second copy of
 * this rule, and the second copy drifts: two runners disagree about a row whose
 * blocker is done, and the row is either worked twice or never.
 *
 * So the rule lives here, once, and is exported.
 */

import { parseKey, keyOrder } from './key.js'
import type { Task } from './store.js'

export interface Waiting {
  id: string
  /** The blockers that are not done yet, as written - a sibling repo's key included. */
  waitingOn: string[]
}

export interface NextResult {
  claimable: Task[]
  waiting: Waiting[]
}

export interface NextOptions {
  lane?: string
  limit?: number
}

/**
 * A blocker this store cannot see. `vant:T009-PAY-11111` names a row elsewhere;
 * `T009-PAY-11111` in a lane this store owns names nothing, which is a dangling
 * blocker `check` fails on. Either way the row is not ready, and a runner that
 * assumed it was would start work that another board already did.
 */
const blockersOf = (task: Task): string[] => {
  const out = [...(task.blockedBy ?? [])]
  // A key in `links` was the only way to say "blocked by" before v2, so it still
  // counts - the same rule the cycle check applies.
  for (const link of task.links) if (parseKey(link) && !out.includes(link)) out.push(link)
  return out
}

export function nextTasks(tasks: Task[], options: NextOptions = {}): NextResult {
  const byId = new Map(tasks.map((task) => [task.id, task]))
  const lane = options.lane?.toUpperCase()
  const claimable: Task[] = []
  const waiting: Waiting[] = []

  for (const task of tasks) {
    if (lane && task.lane !== lane) continue
    // `blocked` is a person saying "do not start this"; it is not claimable even
    // when every blocker below it is done, because re-opening is their call.
    if (task.status !== 'todo' || task.owner) continue
    const open = blockersOf(task).filter((key) => {
      const blocker = byId.get(key)
      // Unresolved counts as waiting: an external key, or a dangling one.
      return !blocker || blocker.status !== 'done'
    })
    if (open.length) waiting.push({ id: task.id, waitingOn: open })
    else claimable.push(task)
  }

  claimable.sort((a, b) => keyOrder(a.id, b.id))
  waiting.sort((a, b) => keyOrder(a.id, b.id))
  const capped = options.limit !== undefined ? claimable.slice(0, Math.max(0, options.limit)) : claimable
  return { claimable: capped, waiting }
}
