/**
 * The local tools every assistant has: its own memory.
 *
 * A frame with no peers installed still needs a belt worth running, or the first
 * thing an adopter does is write a tool before they can see a turn end. These
 * three are the smallest set that makes a turn observable: remember something,
 * recall it by key, and search it by words.
 *
 * Each declares no `peer`, so a local-only policy allows them and an absent
 * `bridgestruct` changes nothing.
 */

import type { Memory } from './memory.js'
import { defineTool, type Tool } from './toolbelt.js'

const str = (value: unknown, field: string): string => {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`a ${field} is required`)
  return value
}

export function memoryTools(memory: Memory): Tool[] {
  return [
    defineTool({
      name: 'memory.set',
      description: 'Remember a short note under a key',
      plan: (args) => {
        const key = str(args.key, 'key')
        const text = String(args.text ?? '')
        return { summary: `remember ${text.length} character(s) under "${key}"`, steps: [`write memory key ${JSON.stringify(key)}`] }
      },
      commit: (args) =>
        memory.set(str(args.key, 'key'), String(args.text ?? ''), {
          tags: Array.isArray(args.tags) ? args.tags.map((tag) => String(tag)) : undefined,
        }),
    }),

    defineTool({
      name: 'memory.get',
      description: 'Recall a note by key',
      plan: (args) => {
        const key = str(args.key, 'key')
        return { summary: `recall "${key}"`, steps: [`read memory key ${JSON.stringify(key)}`] }
      },
      commit: (args) => memory.get(str(args.key, 'key')) ?? null,
    }),

    defineTool({
      name: 'memory.search',
      description: 'Find notes by words',
      plan: (args) => {
        const query = str(args.query, 'query')
        return { summary: `search memory for "${query}"`, steps: [`score every note against ${JSON.stringify(query)}`] }
      },
      commit: (args) =>
        memory.search(str(args.query, 'query'), {
          limit: typeof args.limit === 'number' ? args.limit : undefined,
        }),
    }),
  ]
}
