/**
 * Bridges from `bridgestruct`, attached as tools and as a wake source.
 *
 * `bridgestruct` gives one call shape over agent services - `list`, `read`,
 * `send`, `start`, `status` - and this file turns that shape into toolbelt tools
 * and into an inbox source. It is written against the *shape*, not the package:
 * `BridgeLike` is the five methods and the capability flags, so a fake bridge in
 * a test and the real `createOpenHandsBridge()` are the same thing here, and
 * `bridgestruct` never has to be installed for this module to load.
 *
 * Two consequences worth naming:
 *
 * - A bridge tool declares `peer: 'bridgestruct'`, so a frame with the package
 *   absent refuses it through the policy instead of failing at call time.
 * - Only a capability the bridge declares becomes a tool. A service that cannot
 *   start a conversation does not get a `start` tool that always throws.
 */

import type { Wake } from './inbox.js'
import { defineTool, type Tool } from './toolbelt.js'

export interface BridgeCapabilities {
  list?: boolean
  read?: boolean
  send?: boolean
  start?: boolean
  status?: boolean
}

export interface BridgeMessageLike {
  id: string
  role?: string
  text?: string
  kind?: string
}

export interface ConversationReadLike {
  messages?: BridgeMessageLike[]
  finalAnswer?: string
  /** Pass back as `cursor` to read only what arrived after it. */
  cursor?: string
}

/** The part of a `bridgestruct` bridge this frame uses. */
export interface BridgeLike {
  name: string
  capabilities?: BridgeCapabilities
  list?(options?: { limit?: number }): Promise<unknown>
  read?(id: string, options?: { cursor?: string; limit?: number }): Promise<ConversationReadLike>
  send?(id: string, message: string, options?: { whenBusy?: string }): Promise<unknown>
  start?(input: { repository?: string; message: string }): Promise<{ id: string }>
  status?(id: string): Promise<unknown>
}

const METHODS = ['list', 'read', 'send', 'start', 'status'] as const
type Method = (typeof METHODS)[number]

/** A bridge is a name, its capabilities, and the methods it says it has. */
export function isBridge(value: unknown): value is BridgeLike {
  const holder = value as BridgeLike | null | undefined
  if (!holder || typeof holder !== 'object') return false
  if (typeof holder.name !== 'string' || !holder.name.trim()) return false
  return METHODS.some((method) => typeof holder[method] === 'function')
}

const str = (value: unknown, field: string): string => {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`a ${field} is required`)
  return value
}

const optionalStr = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value : undefined

const supports = (bridge: BridgeLike, method: Method): boolean =>
  typeof bridge[method] === 'function' && (bridge.capabilities?.[method] ?? true) !== false

/**
 * One tool per declared capability, named `bridge.<service>.<capability>`.
 *
 * The service is in the name because two bridges on one belt would otherwise
 * both offer `bridge.send`, and the belt refuses a duplicate name rather than
 * picking one.
 */
export function bridgeTools(bridge: BridgeLike): Tool[] {
  if (!isBridge(bridge)) throw new Error('bridgeTools needs a bridge: a name and at least one of list, read, send, start, status')
  const service = bridge.name.trim()
  const peer = 'bridgestruct'
  const tools: Tool[] = []

  if (supports(bridge, 'list')) {
    tools.push(
      defineTool({
        name: `bridge.${service}.list`,
        description: `List conversations on ${service}`,
        peer,
        plan: () => ({ summary: `list conversations on ${service}`, steps: [`call ${service}.list()`] }),
        commit: (args) => bridge.list!({ limit: typeof args.limit === 'number' ? args.limit : undefined }),
      }),
    )
  }

  if (supports(bridge, 'read')) {
    tools.push(
      defineTool({
        name: `bridge.${service}.read`,
        description: `Read one conversation on ${service}`,
        peer,
        plan: (args) => {
          const id = str(args.id, 'conversation id')
          const cursor = optionalStr(args.cursor)
          return {
            summary: `read conversation ${id} on ${service}${cursor ? ` after ${cursor}` : ''}`,
            steps: [`call ${service}.read(${JSON.stringify(id)})`],
          }
        },
        commit: (args) => bridge.read!(str(args.id, 'conversation id'), { cursor: optionalStr(args.cursor) }),
      }),
    )
  }

  if (supports(bridge, 'send')) {
    tools.push(
      defineTool({
        name: `bridge.${service}.send`,
        description: `Send a message to a conversation on ${service}`,
        peer,
        plan: (args) => {
          const id = str(args.id, 'conversation id')
          const text = str(args.message, 'message')
          return {
            summary: `send ${text.length} character(s) to conversation ${id} on ${service}`,
            steps: [`call ${service}.send(${JSON.stringify(id)}, ...)`, 'the service accepts or refuses; a refusal comes back as a result, not a throw'],
          }
        },
        commit: (args) =>
          bridge.send!(str(args.id, 'conversation id'), str(args.message, 'message'), {
            whenBusy: optionalStr(args.whenBusy),
          }),
      }),
    )
  }

  if (supports(bridge, 'start')) {
    tools.push(
      defineTool({
        name: `bridge.${service}.start`,
        description: `Start a new conversation on ${service}`,
        peer,
        plan: (args) => {
          const text = str(args.message, 'message')
          const repository = optionalStr(args.repository)
          return {
            summary: `start a conversation on ${service}${repository ? ` for ${repository}` : ''} with ${text.length} character(s)`,
            steps: [`call ${service}.start(...)`],
          }
        },
        commit: (args) =>
          bridge.start!({ repository: optionalStr(args.repository), message: str(args.message, 'message') }),
      }),
    )
  }

  if (supports(bridge, 'status')) {
    tools.push(
      defineTool({
        name: `bridge.${service}.status`,
        description: `Read the state of a conversation on ${service}`,
        peer,
        plan: (args) => {
          const id = str(args.id, 'conversation id')
          return { summary: `read the state of conversation ${id} on ${service}`, steps: [`call ${service}.status(${JSON.stringify(id)})`] }
        },
        commit: (args) => bridge.status!(str(args.id, 'conversation id')),
      }),
    )
  }

  return tools
}

export interface BridgeSourceOptions {
  /** Read only what arrived after this message id or ISO timestamp. */
  cursor?: string
}

/**
 * A conversation as an inbox source.
 *
 * Each message is one wake, keyed by its own id, so the inbox's dedupe does the
 * work: a poll that returns the same three messages wakes the assistant once.
 * The cursor advances after a successful read, so a poll that throws leaves it
 * where it was and the messages are not lost.
 */
export function bridgeSource(bridge: BridgeLike, conversationId: string, options: BridgeSourceOptions = {}): () => Promise<Wake[]> {
  if (!supports(bridge, 'read')) throw new Error(`bridge ${bridge.name} cannot read, so it cannot wake the inbox`)
  const id = str(conversationId, 'conversation id')
  let cursor = options.cursor
  return async () => {
    const page = await bridge.read!(id, cursor ? { cursor } : undefined)
    const messages = page.messages ?? []
    const next = page.cursor ?? messages[messages.length - 1]?.id
    if (next) cursor = next
    return messages.map((message) => ({
      id: message.id,
      kind: 'bridge' as const,
      thread: id,
      text: message.text ?? '',
      payload: message,
    }))
  }
}
