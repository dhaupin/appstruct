/**
 * The inbox: the events that wake the assistant, each exactly once.
 *
 * Four things wake it - a chat turn that ended, an app event, a schedule, a pull
 * request update - and every one of them arrives through a plain function. A
 * source is `() => Wake | Wake[] | null`, so a schedule is a function that reads a
 * clock, an app event is a function over a queue, a PR update is a function over
 * a webhook queue, and a bridgestruct conversation is `bridgeSource(bridge, id)`.
 * `sources.ts` builds each of the four from the event a caller actually has.
 *
 * **One dedupe rule.** An event's identity is `kind:id`, and the inbox remembers
 * every identity it has drained. Two sources reporting the same event wake the
 * assistant once; a source polled twice wakes it once. The rule is one line
 * because a second rule ("also dedupe by text") is a rule that disagrees with
 * the first, and the disagreement shows up as a double run.
 *
 * A wake with no id cannot be deduped, so it is refused by name. Silently
 * minting an id would make every poll a new event, which is the bug this file
 * exists to prevent.
 */

export type WakeKind = 'chat' | 'app' | 'schedule' | 'bridge' | 'pr'

export interface Wake {
  /** Stable across polls and sources. The same event wakes the assistant once. */
  id: string
  kind: WakeKind
  /** Wall stamp, for display. Not read by the dedupe. */
  at?: string
  /** The thread this wake belongs to, when it has one. */
  thread?: string
  /** What the assistant is asked, in words. */
  text?: string
  payload?: unknown
}

export interface SeenStore {
  has(identity: string): boolean
  add(identity: string): void
}

export function createMemorySeen(): SeenStore {
  const seen = new Set<string>()
  return {
    has: (identity) => seen.has(identity),
    add: (identity) => {
      seen.add(identity)
    },
  }
}

export type Source = () => Wake | Wake[] | null | undefined | Promise<Wake | Wake[] | null | undefined>

export interface InboxOptions {
  sources: readonly Source[]
  /** Where the dedupe remembers. Default: in memory, so a restart forgets. */
  seen?: SeenStore
}

export interface Inbox {
  /** Unseen events, without marking them. */
  peek(): Promise<Wake[]>
  /** Unseen events, marked seen so the next drain does not return them. */
  drain(): Promise<Wake[]>
}

/** The identity of one wake: the whole dedupe rule. */
export function wakeKey(kind: WakeKind, id: string): string {
  return `${kind}:${id}`
}

const collect = async (source: Source, index: number): Promise<Wake[]> => {
  let raw: Wake | Wake[] | null | undefined
  try {
    raw = await source()
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    throw new Error(`inbox source ${index} failed: ${reason}`)
  }
  if (raw === null || raw === undefined) return []
  const list = Array.isArray(raw) ? raw : [raw]
  return list.map((wake, at) => {
    if (!wake || typeof wake !== 'object') throw new Error(`inbox source ${index} returned ${typeof wake} at ${at}`)
    if (!wake.kind) throw new Error(`inbox source ${index} returned a wake with no kind at ${at}`)
    if (typeof wake.id !== 'string' || !wake.id.trim()) {
      throw new Error(
        `inbox source ${index} returned a ${wake.kind} wake with no id at ${at}; a wake without an id cannot be deduped, and minting one would wake the assistant on every poll`,
      )
    }
    return wake
  })
}

export function createInbox(options: InboxOptions): Inbox {
  const seen = options.seen ?? createMemorySeen()

  const fresh = async (mark: boolean): Promise<Wake[]> => {
    const out: Wake[] = []
    const taken = new Set<string>()
    for (const [index, source] of options.sources.entries()) {
      for (const wake of await collect(source, index)) {
        const identity = wakeKey(wake.kind, wake.id.trim())
        if (taken.has(identity) || seen.has(identity)) continue
        taken.add(identity)
        out.push(wake)
        if (mark) seen.add(identity)
      }
    }
    return out
  }

  return {
    peek: () => fresh(false),
    drain: () => fresh(true),
  }
}
