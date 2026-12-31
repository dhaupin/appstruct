/**
 * The board: work comes from `@creadev.org/tasks`, and this is the port it
 * arrives through.
 *
 * The runner claims a row, works a turn, and writes the result back. The rules
 * for what "claimable" means are not here - they are `nextTasks` from
 * `@creadev.org/tasks`, because a second copy of that rule in a runner is a
 * second answer to "may I start this", and two runners that disagree about one
 * row either work it twice or never.
 *
 * So this file is only the seam: read the rows, write the rows, append to the
 * log. `createMemoryBoard` is the reference implementation - not durable, useful
 * for a test or an example - and `createFileBoard` is the one a repo uses.
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { appendLog, formatLane, parseLane, type LogEntry, type Task } from '@creadev.org/tasks'

export type { LogEntry, Task }

/** The column sets `formatLane` accepts. Named here because `tasks` keeps the alias private. */
export type LaneShape = 'v1' | 'v2'

export interface TaskBoard {
  /** Every row in the store, all lanes. */
  read(): Task[]
  /** Replace the rows. A board writes the whole store, not one row. */
  write(tasks: readonly Task[]): void
  /** Append one entry to `log/<date>.md`. */
  log(date: string, entry: LogEntry): void
}

export interface MemoryBoard extends TaskBoard {
  /** What `log` has been given, for a test to assert on. */
  logs(): readonly { date: string; entry: LogEntry }[]
}

export function createMemoryBoard(rows: readonly Task[] = []): MemoryBoard {
  let tasks = [...rows]
  const entries: { date: string; entry: LogEntry }[] = []
  return {
    read: () => [...tasks],
    write: (next) => {
      tasks = [...next]
    },
    log: (date, entry) => {
      entries.push({ date, entry })
    },
    logs: () => [...entries],
  }
}

export interface FileBoardOptions {
  /** Column set for a lane this board has to create. Default `v2`. */
  shape?: LaneShape
}

const SKIP = new Set(['README.md', 'reserved.json', 'tasks.config.json'])

/**
 * A board over `labs/tasks/` on disk.
 *
 * A lane that will not parse is refused rather than written over: `parseLane`
 * returns both rows and problems, and a board that took the rows and ignored the
 * problems would rewrite the file without the row it could not read.
 */
export function createFileBoard(dir: string, options: FileBoardOptions = {}): TaskBoard {
  const shapes = new Map<string, LaneShape>()

  const laneFiles = (): string[] => {
    if (!existsSync(dir)) return []
    return readdirSync(dir)
      .filter((name) => name.endsWith('.md') && !SKIP.has(name))
      .sort()
  }

  return {
    read() {
      const tasks: Task[] = []
      for (const name of laneFiles()) {
        const lane = name.replace(/\.md$/, '')
        const parsed = parseLane(lane, readFileSync(join(dir, name), 'utf8'), join(dir, name))
        if (parsed.problems.length) {
          const first = parsed.problems[0]
          throw new Error(`${first.where}: ${first.message}`)
        }
        shapes.set(lane, parsed.shape)
        tasks.push(...parsed.tasks)
      }
      return tasks
    },

    write(next) {
      const byLane = new Map<string, Task[]>()
      for (const task of next) {
        const rows = byLane.get(task.lane) ?? []
        rows.push(task)
        byLane.set(task.lane, rows)
      }
      mkdirSync(dir, { recursive: true })
      for (const [lane, rows] of byLane) {
        const shape = shapes.get(lane) ?? options.shape ?? 'v2'
        writeFileSync(join(dir, `${lane}.md`), formatLane(lane, rows, shape))
      }
    },

    log(date, entry) {
      const logDir = join(dir, 'log')
      mkdirSync(logDir, { recursive: true })
      const path = join(logDir, `${date}.md`)
      const existing = existsSync(path) ? readFileSync(path, 'utf8') : null
      writeFileSync(path, appendLog(existing, date, entry))
    },
  }
}
