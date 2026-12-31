/**
 * Memory: small, searchable, and honest about what it is.
 *
 * A key-value store with a word search, plus a per-thread scratchpad on top of
 * the same store. Not a vector index and not a database: the point is that an
 * assistant can remember "the deploy key lives in 1Password" and find it again
 * from the words "deploy key" without the caller embedding anything.
 *
 * Two rules the implementation keeps:
 *
 * 1. **Search is deterministic.** Same store, same query, same order: score
 *    first, then the key. A store that returns a different answer per call
 *    cannot be tested, and an assistant that remembers something different each
 *    time is worse than one that forgets.
 * 2. **A hit says why it matched.** The matched words come back with the entry,
 *    so a surprising result is explainable without reading the scorer.
 */

export interface MemoryEntry {
  key: string
  text: string
  tags: string[]
  /** Wall stamp, for display and for a stable tie-break. Not a deadline. */
  at: string
}

export interface MemoryHit {
  entry: MemoryEntry
  score: number
  matched: string[]
}

export interface MemoryOptions {
  /** Wall stamp for an entry. Default: `new Date().toISOString()`. */
  now?: () => string
}

export interface Memory {
  set(key: string, text: string, options?: { tags?: readonly string[] }): MemoryEntry
  get(key: string): MemoryEntry | undefined
  list(): MemoryEntry[]
  remove(key: string): boolean
  search(query: string, options?: { limit?: number }): MemoryHit[]
  /** The entries as plain data, so a caller can persist them. */
  snapshot(): MemoryEntry[]
  restore(entries: readonly MemoryEntry[]): void
}

/** Words that carry no signal in a search. Short and fixed on purpose. */
const STOPWORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'but', 'by', 'for', 'from', 'has', 'have', 'in', 'is', 'it',
  'its', 'of', 'on', 'or', 'that', 'the', 'this', 'to', 'was', 'were', 'will', 'with',
])

/**
 * The words of a string: lowercase alphanumeric runs, stopwords and
 * single characters dropped. Unicode-aware, so a name with an accent survives.
 */
export function words(text: string): string[] {
  return String(text)
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 1 && !STOPWORDS.has(word))
}

const cleanKey = (key: string): string => {
  const value = String(key ?? '').trim()
  if (!value) throw new Error('a memory key is required')
  return value
}

export function createMemory(options: MemoryOptions = {}): Memory {
  const now = options.now ?? (() => new Date().toISOString())
  const entries = new Map<string, MemoryEntry>()

  return {
    set(key, text, setOptions = {}) {
      const clean = cleanKey(key)
      const entry: MemoryEntry = {
        key: clean,
        text: String(text ?? ''),
        tags: [...(setOptions.tags ?? [])].map((tag) => String(tag).trim()).filter(Boolean),
        at: now(),
      }
      entries.set(clean, entry)
      return entry
    },

    get(key) {
      return entries.get(String(key ?? '').trim())
    },

    list() {
      return [...entries.values()]
    },

    remove(key) {
      return entries.delete(String(key ?? '').trim())
    },

    search(query, searchOptions = {}) {
      const wanted = [...new Set(words(query))]
      if (!wanted.length) return []
      const limit = searchOptions.limit ?? 10
      const hits: MemoryHit[] = []
      for (const entry of entries.values()) {
        const inText = new Set(words(`${entry.text} ${entry.tags.join(' ')}`))
        const inKey = new Set(words(entry.key))
        const matched = wanted.filter((word) => inText.has(word) || inKey.has(word))
        if (!matched.length) continue
        // A key is a short, deliberate label, so a match there is worth more
        // than the same word buried in a paragraph.
        const keyHits = matched.filter((word) => inKey.has(word)).length
        hits.push({ entry, score: matched.length + keyHits, matched })
      }
      return hits
        .sort((a, b) => b.score - a.score || a.entry.key.localeCompare(b.entry.key))
        .slice(0, Math.max(0, limit))
    },

    snapshot() {
      return [...entries.values()].map((entry) => ({ ...entry, tags: [...entry.tags] }))
    },

    restore(restored) {
      entries.clear()
      for (const entry of restored) {
        entries.set(entry.key, { ...entry, tags: [...(entry.tags ?? [])] })
      }
    },
  }
}

export interface Scratchpad {
  /** Append one line of thinking or one answer. */
  append(text: string): void
  /** Everything this thread has written, oldest first. */
  read(): string
  /**
   * The pad as a small page: a heading and the notes, oldest first.
   *
   * This is the thing a person reads and a model is given. It is not a chat log:
   * the pad keeps what the assistant decided, capped at `maxChars`, and the
   * conversation itself belongs to `bridgestruct`.
   */
  page(): string
  /** Forget the pad completely, so a search cannot find it and a read is empty. */
  clear(): void
}

export interface ScratchpadOptions {
  /** How much text one pad may hold. Default 4000 characters. */
  maxChars?: number
}

/** The key a thread's scratchpad lives under, so it is findable like anything else. */
export const scratchpadKey = (thread: string): string => `thread:${String(thread ?? '').trim()}`

/**
 * A scratchpad per thread, kept in the same memory.
 *
 * One thread, one pad: a run that answered in thread A must not read thread B's
 * notes, and the key prefix is what enforces it. The pad is text, not a list,
 * because that is what a model is given.
 *
 * The pad is **bounded**. An unbounded pad is a chat log wearing a different
 * name: it grows every turn, it is copied into every prompt, and by the tenth
 * turn the assistant is reading its own transcript instead of its notes. When
 * `maxChars` is reached the oldest whole lines are dropped, so what is left is
 * the most recent thinking at a size a person can read.
 */
export function createScratchpad(memory: Memory, thread: string, options: ScratchpadOptions = {}): Scratchpad {
  const key = scratchpadKey(thread)
  if (!String(thread ?? '').trim()) throw new Error('a scratchpad needs a thread')
  const maxChars = Math.max(200, options.maxChars ?? 4000)

  const trim = (text: string): string => {
    if (text.length <= maxChars) return text
    const lines = text.split('\n')
    const kept: string[] = []
    let size = 0
    for (let at = lines.length - 1; at >= 0; at -= 1) {
      const line = lines[at]
      const cost = line.length + (kept.length ? 1 : 0)
      if (size + cost > maxChars) break
      kept.unshift(line)
      size += cost
    }
    return kept.join('\n')
  }

  return {
    append(text) {
      const line = String(text ?? '').trim()
      if (!line) return
      const existing = memory.get(key)?.text ?? ''
      const next = trim(existing ? `${existing}\n${line}` : line)
      memory.set(key, next, { tags: ['scratchpad'] })
    },
    read() {
      return memory.get(key)?.text ?? ''
    },
    page() {
      const body = memory.get(key)?.text ?? ''
      return [`# ${thread}`, '', body].join('\n').trimEnd()
    },
    clear() {
      memory.remove(key)
    },
  }
}
