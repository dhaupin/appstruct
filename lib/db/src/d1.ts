/**
 * The structural shape of a Cloudflare D1 binding.
 *
 * Types only. This module declares no driver and no pool, and the reason is in
 * `docs/index.md`: D1 has no connection to hold, so a `Driver` over it would be
 * a pool that pools nothing. What it does have is a shape, and two packages
 * needed that shape - `@creadev.org/payments/store-d1` and
 * `@creadev.org/security/rate-limit-d1` - so each declared it, and they had
 * already drifted: `success` was optional in one and required in the other, and
 * `run()` was generic in one only. A binding has one shape, and a second copy of
 * it is a second answer to the same question.
 *
 * Narrow on purpose. Only `prepare()` is required, because that is all the two
 * ports call; a real binding has `batch`, `exec`, `dump` and `withSession` as
 * well and still satisfies this. Declaring the whole surface would make the
 * type harder to fake in a test and no more true.
 *
 * ```typescript
 * import type { D1Database } from '@creadev.org/db/d1';
 * ```
 */

/** What a D1 statement answers with. `success` is absent on some bindings, so it is optional. */
export interface D1Result<T = unknown> {
  results?: T[];
  success?: boolean;
  meta?: {
    changes?: number;
    last_row_id?: number;
    duration?: number;
    rows_read?: number;
    rows_written?: number;
  };
}

/** A prepared statement, as far as a port needs to see one. */
export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  /** The first row, or `null`. `column` reads one column of that row. */
  first<T = Record<string, unknown>>(column?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run<T = unknown>(): Promise<D1Result<T>>;
}

/** A D1 binding. Pass `env.DB` and nothing else is asked of you. */
export interface D1Database {
  prepare(sql: string): D1PreparedStatement;
}
