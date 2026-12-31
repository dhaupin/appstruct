/**
 * The local tools every assistant has: its own memory.
 *
 * A frame with no peers installed still needs a belt worth running, or the first
 * thing an adopter does is write a tool before they can see a turn end. These
 * three are the smallest set that makes a turn observable: remember something,
 * recall it by key, and search it by words.
 *
 * Each declares no `peer`, so a local-only policy allows them and an absent
 * `bridgestruct` changes nothing. None of them is outward, so none of them needs a
 * grant: remembering something is not speaking for anyone.
 *
 * `memory.forget` is the counterpart that makes the rest honest. A note that
 * cannot be removed is a note an assistant keeps telling a person about after
 * they asked it to stop, and `remove()` already deletes it from the store, the
 * search and the snapshot - the tool is the same operation with a name a model
 * can call.
 */

import { createScratchpad, type Memory, type ScratchpadOptions } from './memory.js'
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

    defineTool({
      name: 'memory.forget',
      description: 'Remove a note completely',
      where: (args) => `memory:${String(args.key ?? '')}`,
      plan: (args) => {
        const key = str(args.key, 'key')
        return { summary: `forget "${key}"`, steps: [`delete memory key ${JSON.stringify(key)}`, 'it is gone from the store, the search and the snapshot'] }
      },
      commit: (args) => {
        const key = str(args.key, 'key')
        return { key, removed: memory.remove(key) }
      },
    }),
  ]
}

/**
 * The scratchpad as tools, so the model can keep its own page.
 *
 * The runner writes the pad on its own - every answer lands there - but a model
 * that wants to rewrite its notes, read them back or drop them has no way to say
 * so without these. The pad is per thread, so every tool takes the thread it is
 * about, and `scratchpad.forget` clears it completely rather than trimming it.
 */
export function scratchpadTools(memory: Memory, options: ScratchpadOptions = {}): Tool[] {
  const pad = (args: Record<string, unknown>) => createScratchpad(memory, str(args.thread, 'thread'), options)

  return [
    defineTool({
      name: 'scratchpad.append',
      description: 'Add a line to this thread\'s scratchpad',
      where: (args) => `thread:${String(args.thread ?? '')}`,
      plan: (args) => {
        const thread = str(args.thread, 'thread')
        const text = str(args.text, 'text')
        return { summary: `add ${text.length} character(s) to ${thread}`, steps: [`append one line to thread ${JSON.stringify(thread)}`] }
      },
      commit: (args) => {
        const line = str(args.text, 'text')
        pad(args).append(line)
        return { thread: str(args.thread, 'thread'), appended: line.length }
      },
    }),

    defineTool({
      name: 'scratchpad.read',
      description: 'Read this thread\'s scratchpad',
      plan: (args) => ({ summary: `read ${str(args.thread, 'thread')}`, steps: [`read the scratchpad of ${JSON.stringify(str(args.thread, 'thread'))}`] }),
      commit: (args) => pad(args).page(),
    }),

    defineTool({
      name: 'scratchpad.forget',
      description: 'Clear this thread\'s scratchpad',
      where: (args) => `thread:${String(args.thread ?? '')}`,
      plan: (args) => ({
        summary: `clear ${str(args.thread, 'thread')}`,
        steps: [`delete the scratchpad of ${JSON.stringify(str(args.thread, 'thread'))}`, 'nothing of it is left to read or search'],
      }),
      commit: (args) => {
        pad(args).clear()
        return { thread: str(args.thread, 'thread'), cleared: true }
      },
    }),
  ]
}