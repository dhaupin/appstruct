/**
 * The memory view: the board as a memstruct store.
 *
 * One row is one record, and the mapping is mostly a translation of things the
 * store already decided:
 *
 * - `cancelled` becomes `deletedAt`. A tombstone is a tombstone; memstruct has a
 *   field for it, and the alternative - dropping the row - hands its number out
 *   again.
 * - `blocked_by` becomes `links`, because a record link is an edge memstruct
 *   carries and a merge preserves.
 * - The body is the row as it appears in the lane file, so a reader that has
 *   never heard of this package can still read the task.
 *
 * `createdAt` is required by the envelope and rows written before the column
 * existed do not have one. Copying `updatedAt` into it silently would be the
 * guess the column was added to end, so the record does it *out loud*:
 * `meta.createdAtApproximate` is true and says which date it borrowed.
 */

import { parseKey } from './key.js'
import { type Task } from './store.js'

export interface MemoryRecord {
  id: string
  createdAt: number
  updatedAt?: number
  deletedAt?: number | null
  kind: string
  scope: string
  body: string
  links: string[]
  provenance: Record<string, unknown>
  meta: Record<string, unknown>
}

export interface MemoryStore {
  memstruct: 1
  records: MemoryRecord[]
}

const ms = (date: string): number | null => {
  if (!date) return null
  const value = Date.parse(`${date}T00:00:00Z`)
  return Number.isFinite(value) ? value : null
}

export interface RecordOptions {
  scope?: string
  source?: string
}

export function renderRecords(tasks: Task[], options: RecordOptions = {}): MemoryStore {
  const scope = options.scope ?? 'repo'
  const source = options.source ?? 'creadev-tasks'
  const lanes = new Set(tasks.map((task) => task.lane))
  const records = [...tasks]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((task): MemoryRecord => {
      const updated = ms(task.updated)
      const created = ms(task.created ?? '')
      const blockedBy = task.blockedBy ?? []
      const local = blockedBy.filter((key) => {
        const parsed = parseKey(key)
        return parsed !== null && lanes.has(parsed.lane)
      })
      const external = blockedBy.filter((key) => !local.includes(key))
      const row = [
        task.id,
        task.title,
        task.status,
        task.owner || '-',
        task.created || '-',
        task.updated || '-',
        task.links.length ? task.links.join(' ') : '-',
        blockedBy.length ? blockedBy.join(' ') : '-',
      ].join(' | ')
      const record: MemoryRecord = {
        id: task.id,
        createdAt: created ?? updated ?? 0,
        ...(updated === null ? {} : { updatedAt: updated }),
        ...(task.status === 'cancelled' ? { deletedAt: updated ?? created ?? 0 } : {}),
        kind: 'task',
        scope,
        body: `| ${row} |`,
        links: local,
        provenance: { source, lane: task.lane, key: task.id },
        meta: {
          status: task.status,
          owner: task.owner,
          created: task.created ?? '',
          updated: task.updated,
          ...(created === null
            ? { createdAtApproximate: true, createdAtFrom: 'updated', reason: 'row written before the created column' }
            : {}),
          ...(external.length ? { externalBlockedBy: external } : {}),
        },
      }
      return record
    })
  return { memstruct: 1, records }
}
