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
 * that wants a second round asks for one with `continue`, which is a `send` that
 * carries a continuation flag - so the same policy, the same dry run and the same
 * receipts apply to it as to the first turn.
 *
 * **A turn stops at the first tool that refuses.** The answer was built on the
 * steps before it, so an answer whose third step did not happen is not an answer
 * - it is a claim. `stopped: 'refused'` says so, and the reason names the tool.
 *
 * **A question stops the turn and parks the row.** `blocked` is a real status in
 * the store, so a turn that ends in a question moves the row there rather than
 * leaving a row that reads as in progress while nobody is on it.
 *
 * **Caps and continuations are opt-in and bounded.** `maxContinues` and
 * `maxDepth` both default to 0, which means "the frame will not continue on its
 * own". A continuation past either limit stops the chain and asks a person, and
 * every continuation that was allowed or refused leaves a receipt.
 *
 * **A looping lane is stopped, not argued with.** The breaker reads the recent
 * turn stream (see `breaker.ts`); when it trips, the lane is marked `looping`,
 * a receipt is written, and in `stop` mode `continue` is refused until a person
 * calls `clearLoop`.
 */

import * as tasks from '@creadev.org/tasks'
import { parseStamp, stamp, stampProblem } from 'timestruct'

import type { Task, TaskBoard } from './board.js'
import { breakerThresholds, detectLoop, type BreakerMode, type BreakerOptions, type BreakerThresholds, type TurnRecord } from './breaker.js'
import type { Guide } from './guide.js'
import { renderGuide } from './guide.js'
import type { Wake } from './inbox.js'
import { createMemory, createScratchpad, type Memory } from './memory.js'
import { refusal, type RefusalCode } from './refusals.js'
import type { Receipts } from './receipts.js'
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
const nextTasksOf = (): NextFn | undefined => {
  try {
    const fn = (tasks as unknown as { nextTasks?: NextFn }).nextTasks
    return typeof fn === 'function' ? fn : undefined
  } catch {
    // A namespace can be a proxy - a bundler's interop, a loader hook, a test
    // double - and a proxy is allowed to throw on a name it does not serve.
    return undefined
  }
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
  /** True when this turn continues the last one rather than starting fresh. */
  continuation: boolean
  /** How many turns deep this chain is, counting this one. */
  depth: number
}

export interface ModelReply {
  text: string
  toolCalls?: readonly ToolCall[]
  /** Set when the reply is a question. A reply whose text ends in `?` is read as one. */
  question?: string
  /** The provider's cap on this reply, when it exposes one. */
  cap?: number
  /** True when the provider stopped at its cap. */
  capped?: boolean
  usage?: { cap?: number; capped?: boolean; finishReason?: string }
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

export type StopReason = 'answer' | 'question' | 'refused' | 'capped' | 'looping'

export interface TurnResult {
  thread: string
  task?: string
  answer: string
  question?: string
  stopped: StopReason
  tools: ToolResult[]
  /** Set when the answer could not be written to the board. The turn still counts. */
  logError?: string
  /** The registry code, when the turn stopped on a refusal. */
  code?: RefusalCode
  /** True when nothing was written: no claim, no scratchpad, no log. */
  dryRun?: boolean
  /** True when this turn was a continuation. */
  continuation?: boolean
  /** Turns in this chain, counting this one. */
  depth?: number
  /** True when the breaker read this turn as part of a loop. */
  looping?: boolean
}

export interface SendOptions {
  /** Continue the last turn in this thread instead of starting a fresh chain. */
  continuation?: boolean
  /** Plan the tools and write nothing. */
  dryRun?: boolean
}

export interface RunnerStatus {
  thread?: string
  /** Turns this runner has completed, for this thread when one is named. */
  turns: number
  /** Continuations this chain has used. */
  continues: number
  /** Turns in this chain, counting the first. */
  depth: number
  /** True when the last reply hit the provider's cap. */
  capped: boolean
  /** The provider's cap, when it exposed one. */
  cap?: number
  /** True when the breaker has tripped on this thread. */
  looping: boolean
  /** True when continuations are refused until a person clears the lane. */
  stopped: boolean
  breaker: { mode: BreakerMode; thresholds: BreakerThresholds }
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
  /** Opt-in: continuations one chain may use. Default 0, which refuses them all. */
  maxContinues?: number
  /** Opt-in: turns one chain may hold, counting the first. Default 0, which means no bound. */
  maxDepth?: number
  /** The loop breaker. Default: warn-only, default thresholds. */
  breaker?: BreakerOptions
  /** Where receipts land. Default: none, which is the honest default for a test. */
  receipts?: Receipts
  /** Milliseconds since the epoch, for receipts and the breaker. Default `Date.now`. */
  now?: () => number
}

export interface Runner {
  run(turn: TurnInput): Promise<TurnResult>
  /** Claim the first claimable row and run one turn on it. `null` when none is ready. */
  next(options?: { lane?: string }): Promise<TurnResult | null>
  /** Run one turn, with the continuation and dry-run flags the caller chose. */
  send(turn: TurnInput, options?: SendOptions): Promise<TurnResult>
  /** Continue the last turn in a thread. A `send` with the continuation flag. */
  continue(turn: TurnInput, options?: SendOptions): Promise<TurnResult>
  status(thread?: string): RunnerStatus
  /** A person says the lane may go on. The receipt names who. */
  clearLoop(thread: string, by: string): void
}

interface Chain {
  turns: number
  continues: number
  depth: number
  cap?: number
  capped: boolean
  looping: boolean
  stopped: boolean
  stream: TurnRecord[]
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

const capIn = (reply: ModelReply): { cap?: number; capped: boolean } => {
  const cap = typeof reply.cap === 'number' ? reply.cap : typeof reply.usage?.cap === 'number' ? reply.usage.cap : undefined
  const reason = String(reply.usage?.finishReason ?? '').toLowerCase()
  const capped = reply.capped === true || reply.usage?.capped === true || reason === 'length' || reason === 'max_tokens'
  return { cap, capped }
}

export function createRunner(options: RunnerOptions): Runner {
  const { guide, model, toolbelt } = options
  const memory = options.memory ?? createMemory()
  const owner = (options.owner ?? 'assistant').trim() || 'assistant'
  const today = options.today ?? (() => dayOf())
  const maxTools = options.maxTools ?? 8
  const maxContinues = Math.max(0, options.maxContinues ?? 0)
  const maxDepth = Math.max(0, options.maxDepth ?? 0)
  const breaker: BreakerOptions = options.breaker ?? { mode: 'warn' }
  const mode: BreakerMode = breaker.mode ?? 'warn'
  const thresholds = breakerThresholds(breaker)
  const now = options.now ?? (() => Date.now())

  /** The guide as it was when the runner was built: a guide that moved is refused. */
  const guideDigest = renderGuide(guide)
  const chains = new Map<string, Chain>()
  let turns = 0

  const chainOf = (thread: string): Chain => {
    const existing = chains.get(thread)
    if (existing) return existing
    const fresh: Chain = { turns: 0, continues: 0, depth: 0, capped: false, looping: false, stopped: false, stream: [] }
    chains.set(thread, fresh)
    return fresh
  }

  const record = (result: TurnResult, chain: Chain): TurnResult => {
    if (result.dryRun) return result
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
    chain.turns += 1
    turns += 1
    return result
  }

  const stop = (result: TurnResult, chain: Chain): TurnResult => record(result, chain)

  const send = async (turn: TurnInput, sendOptions: SendOptions = {}): Promise<TurnResult> => {
    const thread = required(turn.thread, 'thread')
    const continuation = Boolean(sendOptions.continuation)
    const dryRun = Boolean(sendOptions.dryRun)
    const chain = chainOf(thread)

    if (chain.stopped) {
      return stop(
        {
          thread,
          answer: refusal('runner/looping', `the lane ${thread} is looping; a person has to clear it before it continues`).reason,
          stopped: 'looping',
          code: 'runner/looping',
          tools: [],
          looping: true,
        },
        chain,
      )
    }

    if (renderGuide(guide) !== guideDigest) {
      return stop(
        {
          thread,
          answer: refusal('guide/changed', `the guide for ${guide.name} changed after this runner was built; a turn under a different guide is a different assistant`).reason,
          stopped: 'refused',
          code: 'guide/changed',
          tools: [],
        },
        chain,
      )
    }

    if (continuation) {
      if (maxContinues === 0) {
        return stop(
          {
            thread,
            answer: refusal('runner/continue-limit', 'continuation is opt-in; this runner was built with maxContinues 0').reason,
            stopped: 'refused',
            code: 'runner/continue-limit',
            tools: [],
            continuation: true,
          },
          chain,
        )
      }
      if (chain.continues >= maxContinues) {
        options.receipts?.write({
          kind: 'continuation',
          what: 'continue',
          where: `thread:${thread}`,
          thread,
          at: new Date(now()).toISOString(),
          ms: 0,
          ok: false,
          code: 'runner/continue-limit',
          reason: refusal('runner/continue-limit', `${chain.continues} of ${maxContinues} used`).reason,
        })
        const question = `${thread} has continued ${chain.continues} time(s), and the limit is ${maxContinues}. Should it go on?`
        return stop(
          {
            thread,
            answer: refusal('runner/continue-limit', `${chain.continues} of ${maxContinues} used`).reason,
            question,
            stopped: 'capped',
            code: 'runner/continue-limit',
            tools: [],
            continuation: true,
            depth: chain.depth,
          },
          chain,
        )
      }
      if (maxDepth > 0 && chain.depth + 1 > maxDepth) {
        options.receipts?.write({
          kind: 'continuation',
          what: 'continue',
          where: `thread:${thread}`,
          thread,
          at: new Date(now()).toISOString(),
          ms: 0,
          ok: false,
          code: 'runner/depth-limit',
          reason: refusal('runner/depth-limit', `depth ${chain.depth} of ${maxDepth}`).reason,
        })
        const question = `${thread} is ${chain.depth} turns deep, and the limit is ${maxDepth}. Should it go on?`
        return stop(
          {
            thread,
            answer: refusal('runner/depth-limit', `depth ${chain.depth} of ${maxDepth}`).reason,
            question,
            stopped: 'capped',
            code: 'runner/depth-limit',
            tools: [],
            continuation: true,
            depth: chain.depth,
          },
          chain,
        )
      }
      chain.continues += 1
      chain.depth += 1
      options.receipts?.write({
        kind: 'continuation',
        what: 'continue',
        where: `thread:${thread}`,
        thread,
        at: new Date(now()).toISOString(),
        ms: 0,
        ok: true,
        detail: { continues: chain.continues, depth: chain.depth },
      })
    } else {
      chain.continues = 0
      chain.depth = 1
      chain.capped = false
      chain.cap = undefined
    }

    const pad = createScratchpad(memory, thread)
    let row: { id: string; title: string } | undefined

    if (turn.task) {
      const key = required(turn.task, 'task key')
      if (!options.board) {
        return stop(
          {
            thread,
            task: key,
            answer: refusal('board/no-board', `${key} cannot be claimed`).reason,
            stopped: 'refused',
            code: 'board/no-board',
            tools: [],
            continuation,
            depth: chain.depth,
          },
          chain,
        )
      }
      if (dryRun) {
        const known = options.board.read().find((task) => task.id === key)
        row = known ? { id: known.id, title: known.title } : undefined
      } else {
        try {
          const claimed = claimTask(options.board.read(), key, owner, { updated: today() })
          options.board.write(claimed.tasks)
          row = { id: claimed.task.id, title: claimed.task.title }
          options.receipts?.write({
            kind: 'claim',
            what: 'claim',
            where: `board:${claimed.task.lane}`,
            thread,
            task: claimed.task.id,
            at: new Date(now()).toISOString(),
            ms: 0,
            ok: true,
            detail: { owner },
          })
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error)
          options.receipts?.write({
            kind: 'claim',
            what: 'claim',
            where: 'board',
            thread,
            task: key,
            at: new Date(now()).toISOString(),
            ms: 0,
            ok: false,
            code: 'board/claim-refused',
            reason,
          })
          return stop(
            {
              thread,
              task: key,
              answer: refusal('board/claim-refused', reason).reason,
              stopped: 'refused',
              code: 'board/claim-refused',
              tools: [],
              continuation,
              depth: chain.depth,
            },
            chain,
          )
        }
      }
    }

    const input = String(turn.input ?? turn.wake?.text ?? row?.title ?? '').trim()
    const reply = await model({
      guide: renderGuide(guide),
      thread,
      input,
      scratchpad: pad.read(),
      tools: toolbelt.list(),
      continuation,
      depth: chain.depth,
    })

    const calls = [...(reply.toolCalls ?? [])]
    if (calls.length > maxTools) {
      return stop(
        {
          thread,
          task: row?.id,
          answer: refusal('tool/too-many', `the reply asked for ${calls.length} tool calls; one turn may make ${maxTools}`).reason,
          stopped: 'refused',
          code: 'tool/too-many',
          tools: [],
          dryRun,
          continuation,
          depth: chain.depth,
        },
        chain,
      )
    }

    const results: ToolResult[] = []
    for (const call of calls) {
      const result = await toolbelt.call(call.name, call.args ?? {}, { thread, dryRun })
      results.push(result)
      if (!result.ok) {
        return stop(
          {
            thread,
            task: row?.id,
            answer: refusal(result.code ?? 'tool/failed', `${call.name}: ${result.reason ?? 'no reason given'}`).reason,
            stopped: 'refused',
            code: result.code ?? 'tool/failed',
            tools: results,
            dryRun,
            continuation,
            depth: chain.depth,
          },
          chain,
        )
      }
    }

    const answer = String(reply.text ?? '').trim()
    const question = questionIn(reply)
    const { cap, capped } = capIn(reply)
    chain.capped = capped
    chain.cap = cap
    if (!dryRun) pad.append(question ? `Q: ${answer}` : answer)

    if (question && options.board && row && !dryRun) {
      try {
        const updated = updateTask(options.board.read(), row.id, { status: 'blocked', updated: today() })
        options.board.write(updated.tasks)
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error)
        return stop(
          {
            thread,
            task: row.id,
            answer,
            question,
            stopped: 'question',
            tools: results,
            logError: `could not park ${row.id}: ${reason}`,
            continuation,
            depth: chain.depth,
          },
          chain,
        )
      }
    }

    const verdict = detectLoop(
      [...chain.stream, { thread, text: answer, tools: results.map((result) => result.name), at: new Date(now()).toISOString() }],
      { ...breaker, thresholds },
    )
    chain.stream = verdict.window
    if (verdict.looping) {
      chain.looping = true
      if (mode === 'stop') chain.stopped = true
      options.receipts?.write({
        kind: 'loop',
        what: 'loop',
        where: `thread:${thread}`,
        thread,
        at: new Date(now()).toISOString(),
        ms: 0,
        ok: false,
        code: 'runner/looping',
        reason: refusal('runner/looping', `${verdict.pattern}: ${verdict.detail}`).reason,
        detail: { pattern: verdict.pattern, mode, stopped: chain.stopped },
      })
    }

    const stopped: StopReason = capped ? 'capped' : question ? 'question' : 'answer'
    return record(
      {
        thread,
        task: row?.id,
        answer,
        question,
        stopped,
        tools: results,
        dryRun,
        continuation,
        depth: chain.depth,
        ...(verdict.looping ? { looping: true } : {}),
      },
      chain,
    )
  }

  return {
    run: (turn) => send(turn, {}),

    send,

    continue: (turn, continueOptions = {}) => send(turn, { ...continueOptions, continuation: true }),

    async next(nextOptions = {}) {
      if (!options.board) throw new Error('next() needs a board; pass one to createRunner')
      const nextTasks = nextTasksOf()
      if (!nextTasks) {
        const rows = options.board.read()
        const lane = nextOptions.lane
        const hint = rows.find((task) => (lane ? task.lane === lane : true) && task.status === 'todo')
        const example = hint ? `run({ thread, task: ${JSON.stringify(hint.id)} })` : 'run({ thread, task: "<key>" })'
        throw new Error(refusal('runner/no-next-tasks', `this @creadev.org/tasks does not export nextTasks; pass a task key instead, e.g. ${example}`).reason)
      }
      const { claimable } = nextTasks(options.board.read(), { lane: nextOptions.lane })
      const first = claimable[0]
      if (!first) return null
      return send({ thread: `task:${first.id}`, task: first.id, input: first.title }, {})
    },

    status(thread) {
      const chain = thread ? chainOf(thread) : undefined
      return {
        ...(thread ? { thread } : {}),
        turns: chain ? chain.turns : turns,
        continues: chain?.continues ?? 0,
        depth: chain?.depth ?? 0,
        capped: chain?.capped ?? false,
        ...(chain?.cap !== undefined ? { cap: chain.cap } : {}),
        looping: chain?.looping ?? false,
        stopped: chain?.stopped ?? false,
        breaker: { mode, thresholds },
      }
    },

    clearLoop(thread, by) {
      const name = required(thread, 'thread')
      const who = required(by, 'person')
      const chain = chainOf(name)
      chain.looping = false
      chain.stopped = false
      chain.stream = []
      options.receipts?.write({
        kind: 'loop',
        what: 'clear',
        where: `thread:${name}`,
        thread: name,
        at: new Date(now()).toISOString(),
        ms: 0,
        ok: true,
        detail: { clearedBy: who },
      })
    },
  }
}
