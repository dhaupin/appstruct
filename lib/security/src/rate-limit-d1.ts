/**
 * ============================================================================
 * Rate Limiting - the D1 counter
 * ============================================================================
 *
 * `memoryRateLimitStore()` counts in one process. On Pages and Workers that is
 * not a budget: isolates start empty, a restart resets every count, and two
 * instances each allow the full limit. This is the same port over D1, where the
 * row is shared and the database decides who counted first.
 *
 * USAGE:
 * ```typescript
 * import { createRateLimiter } from '@creadev.org/security/rate-limit';
 * import { createD1RateLimitStore, RATE_LIMIT_DDL } from '@creadev.org/security/rate-limit-d1';
 *
 * // Apply RATE_LIMIT_DDL with your own migration tool. It is never run here.
 * const limiter = createRateLimiter({
 *   maxRequests: 120,
 *   windowMs: 60_000,
 *   store: createD1RateLimitStore(env.DB),
 * });
 * ```
 *
 * Four rules live in this file, and each one is a way a counter goes wrong:
 *
 *  1. `increment` is **one statement**. A `SELECT count` followed by an `UPDATE`
 *     lets two isolates both read `0` and both admit, which is the bug the port
 *     exists to prevent.
 *  2. The window comparison is **equality**. A stored `window_start` that
 *     differs from the caller's - earlier *or later* - is a different window and
 *     starts at 1. Later matters: a PoP can be a few seconds ahead, and its row
 *     must not be counted against a slower clock's window.
 *  3. `read` reports the row for **this** window or nothing. A stale row is not
 *     a count.
 *  4. Pruning is **sampled**. A delete on every request is a write on every
 *     request; `pruneRateLimits` is meant to run on a small fraction of calls.
 *
 * The policy stays in `createRateLimiter`: this store counts, and nothing else.
 * No scopes, no endpoint names, no breaker state - those belong to the host.
 *
 * ============================================================================
 */

import type { RateLimitStore } from './rate-limit.js';

/** The subset of the D1 API this store uses. Structural, so no workers-types. */
export interface D1Result<T = unknown> {
  results?: T[];
  success: boolean;
  meta?: { changes?: number; last_row_id?: number };
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(column?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run<T = unknown>(): Promise<D1Result<T>>;
}

export interface D1Database {
  prepare(sql: string): D1PreparedStatement;
}

/**
 * The schema, as data. Exported rather than applied: a store that migrates on
 * construction races every other isolate that starts at the same moment.
 */
export const RATE_LIMIT_DDL = `
CREATE TABLE IF NOT EXISTS rate_limits (
  key          TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  count        INTEGER NOT NULL,
  reset_at     INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS rate_limits_reset_at_idx ON rate_limits (reset_at);
`;

/**
 * One upsert, and the `CASE` is what makes it correct: a matching window adds
 * one, any other window replaces the row with a count of 1.
 */
const INCREMENT_SQL = `
INSERT INTO rate_limits (key, window_start, count, reset_at)
VALUES (?, ?, 1, ?)
ON CONFLICT (key) DO UPDATE SET
  count = CASE
    WHEN rate_limits.window_start = excluded.window_start THEN rate_limits.count + 1
    ELSE 1
  END,
  reset_at = CASE
    WHEN rate_limits.window_start = excluded.window_start THEN rate_limits.reset_at
    ELSE excluded.reset_at
  END,
  window_start = CASE
    WHEN rate_limits.window_start = excluded.window_start THEN rate_limits.window_start
    ELSE excluded.window_start
  END
RETURNING count, reset_at
`;

interface Row {
  window_start: number;
  count: number;
  reset_at: number;
}

function assertWindow(windowStart: number, windowMs: number): void {
  if (!Number.isFinite(windowStart)) throw new RangeError('windowStart must be a finite number');
  if (!Number.isFinite(windowMs) || windowMs <= 0) throw new RangeError('windowMs must be > 0');
}

export function createD1RateLimitStore(db: D1Database): RateLimitStore {
  return {
    async increment(key, windowStart, windowMs) {
      assertWindow(windowStart, windowMs);
      const row = await db
        .prepare(INCREMENT_SQL)
        .bind(key, windowStart, windowStart + windowMs)
        .first<{ count: number; reset_at: number }>();
      if (!row) throw new Error('rate-limit-d1: increment returned no row, so nothing was counted');
      return { count: Number(row.count), resetAt: Number(row.reset_at) };
    },

    async read(key, windowStart) {
      const row = await db
        .prepare('SELECT window_start, count, reset_at FROM rate_limits WHERE key = ?')
        .bind(key)
        .first<Row>();
      // A row from another window is not a count for this one, including a row
      // written by a clock that is ahead of ours.
      if (!row || Number(row.window_start) !== windowStart) return null;
      return { count: Number(row.count), resetAt: Number(row.reset_at) };
    },

    async reset(key) {
      await db.prepare('DELETE FROM rate_limits WHERE key = ?').bind(key).run();
    },
  };
}

/**
 * Drop every row whose window ended before `before`. Returns how many went.
 *
 * Call it on a sample, not on every request: `if (Math.random() < 0.01)
 * await pruneRateLimits(env.DB, Date.now())` is one write per hundred requests
 * instead of one per request. Pruning is housekeeping, never a gate - a request
 * that cannot prune must still be answered.
 */
export async function pruneRateLimits(db: D1Database, before: number): Promise<number> {
  if (!Number.isFinite(before)) throw new RangeError('before must be a finite number');
  const result = await db.prepare('DELETE FROM rate_limits WHERE reset_at < ?').bind(before).run();
  return Number(result.meta?.changes ?? 0);
}
