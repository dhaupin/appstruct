/**
 * The toolbelt: what the assistant can do, each tool with a dry run first.
 *
 * Every tool answers two questions, and they are separate calls on purpose:
 *
 * - `plan(args)` says what would happen, in words, and touches nothing.
 * - `commit(args, context)` does it.
 *
 * A belt that only had `commit` would make a dry run a second implementation
 * that drifts from the real one. Here the dry run is the same object's own
 * description, so `plan` is what the tool promises and `commit` is what it does,
 * and a test can hold the two together.
 *
 * Four rules the belt keeps, each because the alternative loses work quietly:
 *
 * 1. **A refusal is a result, not an exception.** `call` returns `ok: false` with
 *    a registry code, because a runner has to log a refusal and carry on. An
 *    unknown tool name is a refusal too - a belt that threw on a name the model
 *    invented would end a turn that could have continued.
 * 2. **Policy runs before `plan`.** A tool the traveller does not permit is not
 *    even described, and an outward tool with no grant never reaches its
 *    provider.
 * 3. **Every call leaves a receipt**: what ran, where it landed, how long it
 *    took, and whether it was ok or refused.
 * 4. **A commit is idempotent when the caller names it.** With an
 *    `idempotencyKey`, the second call with the same key returns the first
 *    call's output and commits nothing.
 */

import type { OutwardKind, Policy, PolicyContext, PolicyTool } from './policy.js'
import { refusal, type RefusalCode } from './refusals.js'
import { stopwatch, type Receipts } from './receipts.js'

export interface ToolPlan {
  /** One line a person can read before saying yes. */
  summary: string
  /** The effects, one per line, in the order they happen. */
  steps: string[]
}

export interface ToolDescriptor {
  name: string
  description: string
  /** The peer package this tool needs, when it needs one. */
  peer?: string
  /** Set when the call leaves the frame: a message, a pull request, a comment, a task. */
  outward?: OutwardKind
  /** The object the tool touches, when it is fixed. */
  object?: string
}

export interface ToolContext {
  dryRun: boolean
  /** The thread the call belongs to, when the caller has one. */
  thread?: string
}

export interface Tool<Args = Record<string, unknown>> {
  name: string
  description: string
  peer?: string
  /** The outward action this tool performs, when it leaves the frame. */
  outward?: OutwardKind
  /** The object it touches, when that is fixed rather than an argument. */
  object?: string
  /** The object it touches, read off the arguments. */
  objectOf?: (args: Args) => string | undefined
  /** Where the effect lands, for the receipt: `memory:deploy-key`, `github:pr`. */
  where?: (args: Args) => string | undefined
  /** One call's cost, in the traveller budget's unit. */
  cost?: number
  /** How long `commit` may take. Overrides the belt's default. */
  timeoutMs?: number
  plan(args: Args): ToolPlan | Promise<ToolPlan>
  commit(args: Args, context: ToolContext): unknown | Promise<unknown>
}

export interface ToolResult {
  name: string
  ok: boolean
  dryRun: boolean
  plan?: ToolPlan
  output?: unknown
  /** Why it did not run, or why it failed. Present when `ok` is false. */
  reason?: string
  /** The registry code, present whenever `ok` is false. */
  code?: RefusalCode
  /** Set when an idempotency key found this call already done. */
  replayed?: boolean
}

export interface ToolCall {
  name: string
  args?: Record<string, unknown>
}

export interface ToolbeltOptions {
  policy?: Policy
  receipts?: Receipts
  /** How long a commit may take, in ms. Default: no limit. */
  timeoutMs?: number
  /**
   * The key that names one logical call. Two calls with the same key run once:
   * the second returns the first's output with `replayed: true`.
   */
  idempotencyKey?: (name: string, args: Record<string, unknown>) => string | undefined
}

export interface Toolbelt {
  list(): ToolDescriptor[]
  /** The dry run: a plan and nothing else. */
  plan(name: string, args?: Record<string, unknown>, context?: Partial<ToolContext>): Promise<ToolResult>
  /** Plan, then commit, unless `dryRun` is set. */
  call(
    name: string,
    args?: Record<string, unknown>,
    options?: { dryRun?: boolean; thread?: string },
  ): Promise<ToolResult>
}

/** Declare a tool. Sugar, but it keeps the two-method shape in one place. */
export function defineTool<Args extends Record<string, unknown> = Record<string, unknown>>(
  spec: Tool<Args>,
): Tool<Args> {
  if (!spec.name?.trim()) throw new Error('a tool needs a name')
  if (!spec.description?.trim()) throw new Error(`tool ${spec.name} needs a description`)
  if (typeof spec.plan !== 'function') throw new Error(`tool ${spec.name} needs a plan()`)
  if (typeof spec.commit !== 'function') throw new Error(`tool ${spec.name} needs a commit()`)
  return spec
}

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error ?? 'unknown error'))

class ToolTimeout extends Error {
  constructor(name: string, ms: number) {
    super(`${name} did not finish within ${ms}ms`)
    this.name = 'ToolTimeout'
  }
}

const within = async <T>(work: Promise<T>, ms: number, name: string): Promise<T> => {
  if (!(ms > 0)) return work
  let timer: ReturnType<typeof setTimeout> | undefined
  const guard = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ToolTimeout(name, ms)), ms)
  })
  try {
    return await Promise.race([work, guard])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

export function createToolbelt(tools: readonly Tool[], options: ToolbeltOptions = {}): Toolbelt {
  const byName = new Map<string, Tool>()
  for (const tool of tools) {
    if (byName.has(tool.name)) throw new Error(`two tools are named ${tool.name}; a belt has one of each`)
    byName.set(tool.name, tool)
  }
  const done = new Map<string, unknown>()

  const describe = (tool: Tool, args: Record<string, unknown>): PolicyTool => {
    const object = tool.objectOf?.(args) ?? tool.object
    return { name: tool.name, peer: tool.peer, outward: tool.outward, object }
  }

  const receiptFor = (
    tool: Tool,
    args: Record<string, unknown>,
    result: ToolResult,
    ms: number,
    thread: string | undefined,
  ): void => {
    options.receipts?.write({
      kind: 'tool',
      what: tool.name,
      where: tool.where?.(args) ?? (tool.outward ? `outward:${tool.outward}` : tool.peer ? `peer:${tool.peer}` : 'local'),
      thread,
      at: new Date().toISOString(),
      ms,
      ok: result.ok,
      code: result.code,
      reason: result.reason,
      detail: { dryRun: result.dryRun, ...(result.replayed ? { replayed: true } : {}) },
    })
  }

  const run = async (
    tool: Tool,
    args: Record<string, unknown>,
    dryRun: boolean,
    thread: string | undefined,
  ): Promise<ToolResult> => {
    const watch = stopwatch()
    const context: ToolContext = { dryRun, thread }

    let plan: ToolPlan
    try {
      plan = await tool.plan(args)
    } catch (error) {
      const result: ToolResult = { name: tool.name, ok: false, dryRun, code: 'tool/plan-failed', reason: refusal('tool/plan-failed', message(error)).reason }
      receiptFor(tool, args, result, watch.elapsed(), thread)
      return result
    }

    if (dryRun) {
      const result: ToolResult = { name: tool.name, ok: true, dryRun, plan }
      receiptFor(tool, args, result, watch.elapsed(), thread)
      return result
    }

    const key = options.idempotencyKey?.(tool.name, args)
    if (key && done.has(key)) {
      const result: ToolResult = { name: tool.name, ok: true, dryRun: false, plan, output: done.get(key), replayed: true }
      receiptFor(tool, args, result, watch.elapsed(), thread)
      return result
    }

    try {
      const output = await within(Promise.resolve(tool.commit(args, context)), tool.timeoutMs ?? options.timeoutMs ?? 0, tool.name)
      if (key) done.set(key, output)
      const result: ToolResult = { name: tool.name, ok: true, dryRun: false, plan, output }
      receiptFor(tool, args, result, watch.elapsed(), thread)
      return result
    } catch (error) {
      const timedOut = error instanceof ToolTimeout
      const result: ToolResult = {
        name: tool.name,
        ok: false,
        dryRun: false,
        plan,
        code: timedOut ? 'tool/timeout' : 'tool/failed',
        reason: refusal(timedOut ? 'tool/timeout' : 'tool/failed', message(error)).reason,
      }
      receiptFor(tool, args, result, watch.elapsed(), thread)
      return result
    }
  }

  const unknown = (name: string, dryRun: boolean, thread: string | undefined): ToolResult => {
    const known = [...byName.keys()].sort().join(', ') || '(none)'
    const result: ToolResult = {
      name,
      ok: false,
      dryRun,
      code: 'tool/unknown',
      reason: refusal('tool/unknown', `${name}; this belt has ${known}`).reason,
    }
    options.receipts?.write({
      kind: 'tool',
      what: name,
      where: 'local',
      thread,
      at: new Date().toISOString(),
      ms: 0,
      ok: false,
      code: 'tool/unknown',
      reason: result.reason,
    })
    return result
  }

  const check = (tool: Tool, args: Record<string, unknown>, dryRun: boolean, thread: string | undefined): ToolResult | undefined => {
    if (!options.policy) return undefined
    const context: PolicyContext = { args, thread, dryRun }
    const verdict = options.policy.check(describe(tool, args), context)
    if (verdict.ok) return undefined
    return { name: tool.name, ok: false, dryRun, code: verdict.code, reason: verdict.reason }
  }

  return {
    list() {
      return [...byName.values()]
        .map((tool) => ({ name: tool.name, description: tool.description, peer: tool.peer }))
        .sort((a, b) => a.name.localeCompare(b.name))
    },

    async plan(name, args = {}, context = {}) {
      const tool = byName.get(name)
      if (!tool) return unknown(name, true, context.thread)
      const blocked = check(tool, args, true, context.thread)
      if (blocked) {
        receiptFor(tool, args, blocked, 0, context.thread)
        return blocked
      }
      return run(tool, args, true, context.thread)
    },

    async call(name, args = {}, callOptions = {}) {
      const dryRun = Boolean(callOptions.dryRun)
      const tool = byName.get(name)
      if (!tool) return unknown(name, dryRun, callOptions.thread)
      const blocked = check(tool, args, dryRun, callOptions.thread)
      if (blocked) {
        receiptFor(tool, args, blocked, 0, callOptions.thread)
        return blocked
      }
      return run(tool, args, dryRun, callOptions.thread)
    },
  }
}
