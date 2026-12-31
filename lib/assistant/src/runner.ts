/**
 * The runner: one turn, four steps, and a stop when it has a question.
 *
 *     receive -> think -> act -> answer
 *
 * Receive is a wake or a task row. Think is a model function the caller supplies,
 * so this package holds no provider, no key and no opinion about a prompt
 * format. Act is the toolbelt, one call at a time, each with its dry-run plan
 * available. Answer is what the model said, written to the thread's scratchpad
 * and logged back to the task board.
 *
 * **One turn is one model call.** The frame does not loop the model back over
 * the tool results, because a loop is a policy (how many rounds, what counts as
 * progress, when to give up) and every adopter wants a different one. A caller
 * that wants a second round calls `run` again; a caller that wants the loop
 * inside the model function writes it there.
 *
 * **A turn stops at the first tool that refuses.** The answer was built on the
 * steps before it, so an answer whose third step did not happen is not an answer
 * - it is a claim. `stopped: 'refused'` says so, and the reason names the tool.
 *
 * **A question stops the turn and parks the row.** `blocked` is a real status in
 * the store, so a turn that ends in a question moves the row there rather than
 * leaving a row that reads as in progress while nobody is on it.
 */

import * as tasks from '@creadev.org/tasks'
import { parseStamp, stamp, stampProblem } from 'timestruct'

import type { Task, TaskBoard } from './board.js'
import type { Guide } from './guide.js'
import { renderGuide } from './guide.js'
import type { Wake } from './inbox.js'
import { createMemory, createScratchpad, type Memory } from './memory.js'
import type { ToolCall, ToolDescriptor, ToolResult, Toolbelt } from './toolbelt.js'

const { claimTask, updateTask } = tasks

type NextFn = (rows: Task[], options?: { lane?: string }) => { claimable: Task[] }

/**
 * `nextTasks` is in this tree's `tasks` and not in the copy on the registry: the
 * export arrived after 0.4.0 was cut. Reading it off the namespace keeps this
 * package loadable against that copy - a named import would be a link-time
 * SyntaxError that takes the whole frame down - and `next()` refuses by name
 * instead. Nothing else here is affected, because every other export is served.
 */
const nextTasksOf = (): NextFn => {
  const fn = (tasks as unknown as { nextTasks?: NextFn }).nextTasks
  if (typeof fn !== 'function') {
    throw new Error(
      'this @creadev.org/tasks does not export nextTasks, so the runner cannot choose its own rows; pass a task key to run(), or install a tasks that exports it',
    )
  }
  return fn
}

/**
 * The day a log entry is filed under.
 *
 * The same rule `@creadev.org/tasks` applies to a row: the day comes from a
 * timestruct stamp's `date`, which is the calendar day in the zone the stamp
 * names. A UTC slice of an ISO string answers the wrong day for part of every
 * evening, and a log file named for the wrong day splits one session in two.
 */
export function dayOf(wall?: string): string {
  const text = wall ?? stamp()
  const problem = stampProblem(text)
  if (problem !== null) throw new Error(problem)
  const parsed = parseStamp(text)
  if (parsed === null) throw new Error(`wall is not a stamp: ${text}`)
  return parsed.date
}

export interface ModelRequest {
  /** The guide, rendered. The same text every turn. */
  guide: string
  thread: string
  /** What woke it, or the task's title. */
  input: string
  /** This thread's scratchpad, oldest first. */
  scratchpad: string
  tools: ToolDescriptor[]
}

export interface ModelReply {
  text: string
  toolCalls?: readonly ToolCall[]
  /** Set when the reply is a question. A reply whose text ends in `?` is read as one. */
  question?: string
}

export type ModelFn = (request: ModelRequest) => ModelReply | Promise<ModelReply>

export interface TurnInput {
  /** One thread, one scratchpad. Two runs in one thread see each other's notes. */
  thread: string
  /** The task key to claim before thinking. */
  task?: string
  /** What the assistant is asked. Default: the wake's text, else the task's title. */
  input?: string
  wake?: Wake
}

export type StopReason = 'answer' | 'question' | 'refused'

export interface TurnResult {
  thread: string
  task?: string
  answer: string
  question?: string
  stopped: StopReason
  tools: ToolResult[]
  /** Set when the answer could not be written to the board. The turn still counts. */
  logError?: string
}

export interface RunnerOptions {
  guide: Guide
  model: ModelFn
  toolbelt: Toolbelt
  /** Default: a fresh in-memory store, which forgets on restart. */
  memory?: Memory
  /** Without a board the runner still runs a turn; it just has no rows to claim. */
  board?: TaskBoard
  /** Who claims the row. Default `assistant`. */
  owner?: string
  /** The log's day. Default: `dayOf()`, the stamp's own day. */
  today?: () => string
  /** How many tool calls one turn may make. Default 8. */
  maxTools?: number
}

export interface Runner {
  run(turn: TurnInput): Promise<TurnResult>
  /** Claim the first claimable row and run one turn on it. `null` when none is ready. */
  next(options?: { lane?: string }): Promise<TurnResult | null>
}

const required = (value: string | undefined, what: string): string => {
  const text = String(value ?? '').trim()
  if (!text) throw new Error(`a turn needs a ${what}`)
  return text
}

/** A reply is a question when it says so, or when the last thing it does is ask. */
const questionIn = (reply: ModelReply): string | undefined => {
  if (typeof reply.question === 'string' && reply.question.trim()) return reply.question.trim()
  const text = String(reply.text ?? '').trim()
  return text.endsWith('?') ? text : undefined
}

export function createRunner(options: RunnerOptions): Runner {
  const { guide, model, toolbelt } = options
  const memory = options.memory ?? createMemory()
  const owner = (options.owner ?? 'assistant').trim() || 'assistant'
  const today = options.today ?? (() => dayOf())
  const maxTools = options.maxTools ?? 8

  const record = (result: TurnResult): TurnResult => {
    if (!options.board) return result
    const date = today()
    try {
      options.board.log(date, {
        heading: `assistant: ${result.task ?? result.thread}`,
        body: result.question ? `${result.answer}\n\nStopped on a question.` : result.answer,
      })
    } catch (error) {
      result.logError = error instanceof Error ? error.message : String(error)
    }
    return result
  }

  const run = async (turn: TurnInput): Promise<TurnResult> => {
    const thread = required(turn.thread, 'thread')
    const pad = createScratchpad(memory, thread)
    let row: { id: string; title: string } | undefined

    if (turn.task) {
      const key = required(turn.task, 'task key')
      if (!options.board) {
        return record({ thread, task: key, answer: `no board is attached, so ${key} cannot be claimed`, stopped: 'refused', tools: [] })
      }
      try {
        const claimed = claimTask(options.board.read(), key, owner, { updated: today() })
        options.board.write(claimed.tasks)
        row = { id: claimed.task.id, title: claimed.task.title }
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error)
        return record({ thread, task: key, answer: `could not claim ${key}: ${reason}`, stopped: 'refused', tools: [] })
      }
    }

    const input = String(turn.input ?? turn.wake?.text ?? row?.title ?? '').trim()
    const reply = await model({
      guide: renderGuide(guide),
      thread,
      input,
      scratchpad: pad.read(),
      tools: toolbelt.list(),
    })

    const calls = [...(reply.toolCalls ?? [])]
    if (calls.length > maxTools) {
      const answer = `the reply asked for ${calls.length} tool calls; one turn may make ${maxTools}`
      return record({ thread, task: row?.id, answer, stopped: 'refused', tools: [] })
    }

    const tools: ToolResult[] = []
    for (const call of calls) {
      const result = await toolbelt.call(call.name, call.args ?? {}, { thread })
      tools.push(result)
      if (!result.ok) {
        const answer = `${call.name} did not run: ${result.reason ?? 'no reason given'}`
        return record({ thread, task: row?.id, answer, stopped: 'refused', tools })
      }
    }

    const answer = String(reply.text ?? '').trim()
    const question = questionIn(reply)
    pad.append(question ? `Q: ${answer}` : answer)

    if (question && options.board && row) {
      try {
        const updated = updateTask(options.board.read(), row.id, { status: 'blocked', updated: today() })
        options.board.write(updated.tasks)
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error)
        return record({ thread, task: row.id, answer, question, stopped: 'question', tools, logError: `could not park ${row.id}: ${reason}` })
      }
    }

    return record({
      thread,
      task: row?.id,
      answer,
      question,
      stopped: question ? 'question' : 'answer',
      tools,
    })
  }

  return {
    run,

    async next(nextOptions = {}) {
      if (!options.board) throw new Error('next() needs a board; pass one to createRunner')
      const { claimable } = nextTasksOf()(options.board.read(), { lane: nextOptions.lane })
      const first = claimable[0]
      if (!first) return null
      return run({ thread: `task:${first.id}`, task: first.id, input: first.title })
    },
  }
}
