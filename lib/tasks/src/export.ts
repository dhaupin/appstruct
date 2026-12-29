/**
 * The tresridge view: one `.tres` record per row, plus the declaration.
 *
 * tresridge's reader seam takes a record per file, and our store keeps many rows
 * per file, so the honest integration is an export rather than a reader over the
 * markdown: a reader that answered for virtual paths is refused (`walk() named
 * ... which does not exist`), and a reader that handed back a lane as one record
 * would lint lanes, not tasks.
 *
 * The export is mechanical and lossless in both directions: the record id is the
 * key lowercased, because tresridge's id law is `^[a-z0-9][a-z0-9_.:-]*$` and our
 * keys are canonical uppercase; the key itself rides in `key`, so nothing is lost
 * and a reader maps back by uppercasing.
 *
 * `blocked_by` carries only blockers this store can resolve. A sibling repo's key
 * (`vant:T009-PAY-11111`) goes to `external_blocked_by`, which is not a declared
 * edge: tresridge would refuse it as a dangling reference, and it is not dangling
 * - it is elsewhere.
 */

import { type Task } from './store.js'
import { parseKey } from './key.js'

const TRES_ID = /^[a-z0-9][a-z0-9_.:-]*$/

export const tresId = (key: string): string => {
  const id = key.toLowerCase()
  if (!TRES_ID.test(id)) throw new Error(`${key} has no tresridge id form: ${id} is not ^[a-z0-9][a-z0-9_.:-]*$`)
  return id
}

const quote = (value: string): string => JSON.stringify(value)

const list = (values: string[]): string => `[${values.map(quote).join(', ')}]`

export const DECLARATION = `${JSON.stringify(
  {
    schemaVersion: 1,
    families: [{ key: 'tasks', schema: 'TaskRecord' }],
    edges: [{ family: 'tasks', field: 'blocked_by', target: 'tasks', kind: 'refs' }],
  },
  null,
  2,
)}\n`

/**
 * Render the whole tree: `tasks/<id>.tres` per row and `relations.json`.
 * Keys are relative to the export root and sorted, so two runs compare byte for byte.
 */
export function renderTres(tasks: Task[]): Map<string, string> {
  const lanes = new Set(tasks.map((task) => task.lane))
  const out = new Map<string, string>()
  for (const task of [...tasks].sort((a, b) => a.id.localeCompare(b.id))) {
    const local: string[] = []
    const external: string[] = []
    for (const key of task.blockedBy ?? []) {
      const parsed = parseKey(key)
      const isLocal = parsed !== null && lanes.has(parsed.lane)
      if (isLocal) local.push(tresId(key))
      else external.push(key)
    }
    const lines = [
      '[gd_resource type="Resource" script_class="TaskRecord" load_steps=2 format=3]',
      '',
      '[resource]',
      `id = ${quote(tresId(task.id))}`,
      `key = ${quote(task.id)}`,
      `title = ${quote(task.title)}`,
      `status = ${quote(task.status)}`,
      `owner = ${quote(task.owner)}`,
      `created = ${quote(task.created ?? '')}`,
      `updated = ${quote(task.updated)}`,
      `links = ${list(task.links)}`,
      `blocked_by = ${list(local)}`,
      ...(external.length ? [`external_blocked_by = ${list(external)}`] : []),
    ]
    out.set(`tasks/${tresId(task.id)}.tres`, `${lines.join('\n')}\n`)
  }
  out.set('relations.json', DECLARATION)
  return out
}

/**
 * Which rendered files differ from what is on disk. `read` returns `null` for a
 * path that does not exist, so "missing" and "changed" are one verdict - both
 * mean the tree is not what the store says it is.
 */
export function staleTres(tree: Map<string, string>, read: (relative: string) => string | null): string[] {
  const stale: string[] = []
  for (const [relative, text] of tree) if (read(relative) !== text) stale.push(relative)
  return stale
}
