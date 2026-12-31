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
 * A refusal is a result, not an exception: `call` returns `ok: false` with a
 * reason, because a runner has to log a refusal and carry on. That is the one
 * place this package returns rather than throws, and it is deliberate.
 */

import type { Policy } from './policy.js'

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
}

export interface ToolCall {
  name: string
  args?: Record<string, unknown>
}

export interface ToolbeltOptions {
  policy?: Policy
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

const message = (error: unknown): string =>
  error instanceof Error ? error.message : String(error ?? 'unknown error')

export function createToolbelt(tools: readonly Tool[], options: ToolbeltOptions = {}): Toolbelt {
  const byName = new Map<string, Tool>()
  for (const tool of tools) {
    if (byName.has(tool.name)) throw new Error(`two tools are named ${tool.name}; a belt has one of each`)
    byName.set(tool.name, tool)
  }

  const lookup = (name: string): Tool => {
    const tool = byName.get(name)
    if (!tool) {
      const known = [...byName.keys()].sort().join(', ') || '(none)'
      throw new Error(`no tool named ${name}; this belt has ${known}`)
    }
    return tool
  }

  const run = async (tool: Tool, args: Record<string, unknown>, dryRun: boolean, thread?: string): Promise<ToolResult> => {
    const context: ToolContext = { dryRun, thread }
    let plan: ToolPlan
    try {
      plan = await tool.plan(args)
    } catch (error) {
      return { name: tool.name, ok: false, dryRun, reason: `the plan failed: ${message(error)}` }
    }
    if (dryRun) return { name: tool.name, ok: true, dryRun, plan }
    try {
      const output = await tool.commit(args, context)
      return { name: tool.name, ok: true, dryRun: false, plan, output }
    } catch (error) {
      return { name: tool.name, ok: false, dryRun: false, plan, reason: message(error) }
    }
  }

  return {
    list() {
      return [...byName.values()]
        .map((tool) => ({ name: tool.name, description: tool.description, peer: tool.peer }))
        .sort((a, b) => a.name.localeCompare(b.name))
    },

    async plan(name, args = {}, context = {}) {
      const tool = lookup(name)
      const verdict = options.policy?.check(tool)
      if (verdict && !verdict.ok) return { name, ok: false, dryRun: true, reason: verdict.reason }
      return run(tool, args, true, context.thread)
    },

    async call(name, args = {}, callOptions = {}) {
      const tool = lookup(name)
      const verdict = options.policy?.check(tool)
      if (verdict && !verdict.ok) {
        return { name, ok: false, dryRun: Boolean(callOptions.dryRun), reason: verdict.reason }
      }
      return run(tool, args, Boolean(callOptions.dryRun), callOptions.thread)
    },
  }
}
