import { describe, expect, it } from 'vitest'

import { createMemory, createScratchpad, scratchpadKey, words } from './memory.js'
import { memoryTools } from './tools.js'
import { createToolbelt, defineTool } from './toolbelt.js'

describe('memory', () => {
  it('stores, reads back and removes by key', () => {
    const memory = createMemory()
    memory.set('deploy', 'the key lives in 1Password', { tags: ['ops'] })
    expect(memory.get('deploy')?.tags).toEqual(['ops'])
    expect(memory.list()).toHaveLength(1)
    expect(memory.remove('deploy')).toBe(true)
    expect(memory.get('deploy')).toBeUndefined()
  })

  it('finds a note by words, and says which words matched', () => {
    const memory = createMemory()
    memory.set('deploy', 'the deploy key lives in 1Password')
    memory.set('lunch', 'soup')
    const hits = memory.search('where is the deploy key')
    expect(hits).toHaveLength(1)
    expect(hits[0].entry.key).toBe('deploy')
    expect(hits[0].matched).toEqual(['deploy', 'key'])
  })

  it('orders the same way every time, so a test can hold it', () => {
    const memory = createMemory()
    memory.set('b', 'deploy key')
    memory.set('a', 'deploy key')
    const once = memory.search('deploy key').map((hit) => hit.entry.key)
    const twice = memory.search('deploy key').map((hit) => hit.entry.key)
    expect(once).toEqual(['a', 'b'])
    expect(twice).toEqual(once)
  })

  it('scores a key match above a word buried in a paragraph', () => {
    const memory = createMemory()
    memory.set('redis', 'a long note about caches and pools and timeouts')
    memory.set('note', 'redis')
    expect(memory.search('redis')[0].entry.key).toBe('redis')
  })

  it('returns nothing for a query with no words in it', () => {
    const memory = createMemory()
    memory.set('a', 'anything')
    expect(memory.search('   ')).toEqual([])
  })

  it('drops stopwords and single characters from a query', () => {
    expect(words('the a I cat')).toEqual(['cat'])
  })

  it('round-trips through a snapshot, which is how a caller persists it', () => {
    const memory = createMemory()
    memory.set('a', 'one')
    const copy = createMemory()
    copy.restore(memory.snapshot())
    expect(copy.get('a')?.text).toBe('one')
  })

  it('keeps one scratchpad per thread', () => {
    const memory = createMemory()
    const first = createScratchpad(memory, 'thread-a')
    const second = createScratchpad(memory, 'thread-b')
    first.append('answer one')
    first.append('answer two')
    expect(first.read()).toBe('answer one\nanswer two')
    expect(second.read()).toBe('')
    expect(memory.get(scratchpadKey('thread-a'))?.tags).toEqual(['scratchpad'])
    first.clear()
    expect(first.read()).toBe('')
  })

  it('refuses a scratchpad with no thread', () => {
    expect(() => createScratchpad(createMemory(), '  ')).toThrow(/needs a thread/)
  })
})

describe('memory tools', () => {
  it('plans before it commits, and the plan touches nothing', async () => {
    const memory = createMemory()
    const belt = createToolbelt(memoryTools(memory))
    const planned = await belt.plan('memory.set', { key: 'k', text: 'v' })
    expect(planned.ok).toBe(true)
    expect(planned.dryRun).toBe(true)
    expect(planned.plan?.summary).toContain('under "k"')
    expect(memory.get('k')).toBeUndefined()

    const committed = await belt.call('memory.set', { key: 'k', text: 'v' })
    expect(committed.ok).toBe(true)
    expect(memory.get('k')?.text).toBe('v')
  })

  it('recalls and searches through the belt', async () => {
    const memory = createMemory()
    const belt = createToolbelt(memoryTools(memory))
    await belt.call('memory.set', { key: 'deploy', text: 'the key is in 1Password' })
    expect(await belt.call('memory.get', { key: 'deploy' })).toMatchObject({ ok: true })
    const found = await belt.call('memory.search', { query: 'key' })
    expect((found.output as { entry: { key: string } }[])[0].entry.key).toBe('deploy')
    expect(await belt.call('memory.get', { key: 'missing' })).toMatchObject({ ok: true, output: null })
  })

  it('returns a failed plan as a result rather than throwing', async () => {
    const belt = createToolbelt(memoryTools(createMemory()))
    const result = await belt.call('memory.set', {})
    expect(result.ok).toBe(false)
    expect(result.reason).toMatch(/a key is required/)
  })

  it('refuses a duplicate tool name, because a belt has one of each', () => {
    const tool = defineTool({
      name: 'twice',
      description: 'x',
      plan: () => ({ summary: 'x', steps: [] }),
      commit: () => null,
    })
    expect(() => createToolbelt([tool, tool])).toThrow(/two tools are named twice/)
  })

  it('names the belt when a call asks for a tool it does not have, as a refusal', async () => {
    const belt = createToolbelt(memoryTools(createMemory()))
    const result = await belt.call('fs.write', {})
    expect(result).toMatchObject({ ok: false, code: 'tool/unknown' })
    expect(result.reason).toMatch(/no tool has that name: fs\.write; this belt has memory\.forget, memory\.get, memory\.search, memory\.set/)
  })
})
