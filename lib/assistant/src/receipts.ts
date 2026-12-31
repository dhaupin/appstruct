/**
 * Receipts: what the frame did, one line each, for a person to read later.
 *
 * Every side effect the frame performs leaves one: a tool that committed, a
 * continuation that was allowed, a loop that tripped, a grant that refused. The
 * receipt says what happened, to where, how long it took, and whether it was ok
 * or refused - which is the whole list, because a receipt that also narrates is
 * a log, and a log is a different artifact with a different owner.
 *
 * **Durations are monotonic.** `ms` comes from `performance.now()`, never from
 * `Date.now()`: a wall clock that steps mid-call reports a negative duration, and
 * a receipt that says a write took -3ms is a receipt nobody trusts again. The
 * wall stamp `at` is for display and for ordering against another host's records.
 */

import { refusalCode, type RefusalCode } from './refusals.js'

export type ReceiptKind = 'tool' | 'continuation' | 'loop' | 'grant' | 'claim'

export interface Receipt {
  kind: ReceiptKind
  /** The tool, the action, the event: one name a person recognises. */
  what: string
  /** Where it landed: a memory key, a board lane, a provider, a thread. */
  where?: string
  thread?: string
  task?: string
  /** Wall stamp, for display. Never a deadline. */
  at: string
  /** Monotonic milliseconds the call took. */
  ms: number
  ok: boolean
  code?: RefusalCode
  reason?: string
  detail?: Record<string, unknown>
}

export interface ReceiptFilter {
  kind?: ReceiptKind
  thread?: string
  ok?: boolean
  /** Only receipts at or after this wall stamp. */
  since?: string
}

export interface Receipts {
  write(receipt: Receipt): void
  list(filter?: ReceiptFilter): Receipt[]
  clear(): void
}

export interface ReceiptsOptions {
  /** Wall stamp for a receipt. Default: `new Date().toISOString()`. */
  now?: () => string
  /** How many receipts are kept. Default 500: the newest are the ones worth reading. */
  keep?: number
}

const monotonic = (): number =>
  typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now()

/**
 * A stopwatch for one call.
 *
 * `mark()` is taken before the work; `elapsed()` after it. Both read the same
 * monotonic source, so the difference is a duration rather than two wall
 * readings that a clock step can invert.
 */
export function stopwatch(): { elapsed(): number } {
  const started = monotonic()
  return {
    elapsed: () => Math.max(0, Math.round((monotonic() - started) * 1000) / 1000),
  }
}

export function createMemoryReceipts(options: ReceiptsOptions = {}): Receipts {
  const now = options.now ?? (() => new Date().toISOString())
  const keep = Math.max(1, options.keep ?? 500)
  let receipts: Receipt[] = []

  const stamp = (receipt: Omit<Receipt, 'at'> & { at?: string }): Receipt => ({
    ...receipt,
    at: receipt.at ?? now(),
    // Normalise through the registry so a receipt cannot carry a code the frame
    // does not have.
    ...(receipt.code ? { code: refusalCode(receipt) ?? receipt.code } : {}),
  })

  return {
    write(receipt) {
      receipts.push(stamp(receipt))
      if (receipts.length > keep) receipts = receipts.slice(-keep)
    },

    list(filter = {}) {
      return receipts.filter((receipt) => {
        if (filter.kind && receipt.kind !== filter.kind) return false
        if (filter.thread && receipt.thread !== filter.thread) return false
        if (filter.ok !== undefined && receipt.ok !== filter.ok) return false
        if (filter.since && receipt.at < filter.since) return false
        return true
      })
    },

    clear() {
      receipts = []
    },
  }
}
