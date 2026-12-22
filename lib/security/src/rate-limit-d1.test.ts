import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { createRateLimiter } from './rate-limit.js';
import {
  RATE_LIMIT_DDL,
  createD1RateLimitStore,
  pruneRateLimits,
  type D1Database,
  type D1PreparedStatement,
  type D1Result,
} from './rate-limit-d1.js';

// `node:sqlite` is newer than the bundler's builtin list, so it is required at
// runtime rather than imported; the test still runs against real SQLite.
type DatabaseSync = {
  exec(sql: string): void;
  prepare(sql: string): {
    get(...values: unknown[]): unknown;
    all(...values: unknown[]): unknown[];
    run(...values: unknown[]): { changes: number | bigint; lastInsertRowid: number | bigint };
  };
};
const { DatabaseSync: Sqlite } = createRequire(import.meta.url)('node:sqlite') as {
  DatabaseSync: new (path: string) => DatabaseSync;
};

/**
 * A D1 binding over `node:sqlite`. The upsert and the `CASE` run in a real
 * SQLite engine, which is the only way the atomicity claim means anything.
 */
function d1Over(database: DatabaseSync, counter?: { statements: number }): D1Database {
  const statement = (sql: string, values: unknown[]): D1PreparedStatement => ({
    bind: (...next: unknown[]) => statement(sql, next),
    async first<T>(column?: string): Promise<T | null> {
      const row = database.prepare(sql).get(...(values as never[])) as Record<string, unknown> | undefined;
      if (row === undefined) return null;
      return (column ? row[column] : row) as T;
    },
    async all<T>(): Promise<D1Result<T>> {
      return { results: database.prepare(sql).all(...(values as never[])) as T[], success: true };
    },
    async run(): Promise<D1Result<unknown>> {
      const info = database.prepare(sql).run(...(values as never[]));
      return { success: true, meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) } };
    },
  });
  return {
    prepare: (sql: string) => {
      if (counter) counter.statements += 1;
      return statement(sql, []);
    },
  };
}

function freshDatabase(): DatabaseSync {
  const database = new Sqlite(':memory:');
  database.exec(RATE_LIMIT_DDL);
  return database;
}

const WINDOW = 60_000;
const W1 = 1_800_000_000_000; // aligned to WINDOW
const W2 = W1 + WINDOW;

describe('createD1RateLimitStore', () => {
  it('counts two increments on one key as 1 and 2', async () => {
    const database = freshDatabase();
    const store = createD1RateLimitStore(d1Over(database));

    expect(await store.increment('ip:1', W1, WINDOW)).toEqual({ count: 1, resetAt: W1 + WINDOW });
    expect(await store.increment('ip:1', W1, WINDOW)).toEqual({ count: 2, resetAt: W1 + WINDOW });
  });

  it('never lets two stores over one database both count 1', async () => {
    const database = freshDatabase();
    // Two bindings, as two isolates would have: neither can see the other's
    // in-process state, so only the database can decide.
    const a = createD1RateLimitStore(d1Over(database));
    const b = createD1RateLimitStore(d1Over(database));

    const counts = await Promise.all([
      a.increment('ip:1', W1, WINDOW),
      b.increment('ip:1', W1, WINDOW),
      a.increment('ip:1', W1, WINDOW),
      b.increment('ip:1', W1, WINDOW),
    ]);

    expect(counts.map((entry) => entry.count).sort((x, y) => x - y)).toEqual([1, 2, 3, 4]);
  });

  it('starts a new window at 1', async () => {
    const database = freshDatabase();
    const store = createD1RateLimitStore(d1Over(database));
    await store.increment('ip:1', W1, WINDOW);
    await store.increment('ip:1', W1, WINDOW);

    expect(await store.increment('ip:1', W2, WINDOW)).toEqual({ count: 1, resetAt: W2 + WINDOW });
    expect(await store.read('ip:1', W2)).toEqual({ count: 1, resetAt: W2 + WINDOW });
  });

  it('treats a window start in the future as absent', async () => {
    const database = freshDatabase();
    const store = createD1RateLimitStore(d1Over(database));
    // A PoP a few seconds ahead already wrote the next window.
    await store.increment('ip:1', W2, WINDOW);
    await store.increment('ip:1', W2, WINDOW);

    expect(await store.read('ip:1', W1)).toBeNull();
    expect(await store.increment('ip:1', W1, WINDOW)).toEqual({ count: 1, resetAt: W1 + WINDOW });
  });

  it('reads null for a key that was never counted, and for another window', async () => {
    const database = freshDatabase();
    const store = createD1RateLimitStore(d1Over(database));

    expect(await store.read('ip:none', W1)).toBeNull();
    await store.increment('ip:1', W1, WINDOW);
    expect(await store.read('ip:1', W2)).toBeNull();
  });

  it('resets a key', async () => {
    const database = freshDatabase();
    const store = createD1RateLimitStore(d1Over(database));
    await store.increment('ip:1', W1, WINDOW);

    await store.reset('ip:1');
    expect(await store.read('ip:1', W1)).toBeNull();
    expect(await store.increment('ip:1', W1, WINDOW)).toEqual({ count: 1, resetAt: W1 + WINDOW });
  });

  it('increments in one statement', async () => {
    const counter = { statements: 0 };
    const store = createD1RateLimitStore(d1Over(freshDatabase(), counter));

    await store.increment('ip:1', W1, WINDOW);
    expect(counter.statements).toBe(1);
  });

  it('counts per key, not per store', async () => {
    const database = freshDatabase();
    const store = createD1RateLimitStore(d1Over(database));

    await store.increment('ip:1', W1, WINDOW);
    expect(await store.increment('ip:2', W1, WINDOW)).toEqual({ count: 1, resetAt: W1 + WINDOW });
  });

  it('refuses a window that is not a number, and a window of zero length', async () => {
    const store = createD1RateLimitStore(d1Over(freshDatabase()));
    await expect(store.increment('ip:1', Number.NaN, WINDOW)).rejects.toThrow(/windowStart/);
    await expect(store.increment('ip:1', W1, 0)).rejects.toThrow(/windowMs/);
  });
});

describe('pruneRateLimits', () => {
  it('drops ended windows and keeps live ones', async () => {
    const database = freshDatabase();
    const store = createD1RateLimitStore(d1Over(database));
    await store.increment('old', W1, WINDOW);
    await store.increment('live', W2, WINDOW);

    const removed = await pruneRateLimits(d1Over(database), W2 + 1);

    expect(removed).toBe(1);
    expect(await store.read('old', W1)).toBeNull();
    expect(await store.read('live', W2)).not.toBeNull();
  });

  it('keeps a row whose window ends exactly at the cutoff', async () => {
    const database = freshDatabase();
    const store = createD1RateLimitStore(d1Over(database));
    await store.increment('boundary', W1, WINDOW);

    // A window ending at `before` is still the window `before` sits on the edge
    // of; deleting it on a clock that is a millisecond fast would lose a count.
    expect(await pruneRateLimits(d1Over(database), W2)).toBe(0);
    expect(await store.read('boundary', W1)).not.toBeNull();
  });

  it('returns 0 when nothing is expired', async () => {
    const database = freshDatabase();
    const store = createD1RateLimitStore(d1Over(database));
    await store.increment('live', W2, WINDOW);

    expect(await pruneRateLimits(d1Over(database), W2)).toBe(0);
  });
});

describe('the D1 store under the limiter', () => {
  const limiterOver = (database: DatabaseSync, maxRequests: number, now: () => number) =>
    createRateLimiter({ maxRequests, windowMs: WINDOW, store: createD1RateLimitStore(d1Over(database)), now });

  it('allows maxRequests and then refuses, across two limiters on one database', async () => {
    const database = freshDatabase();
    const first = limiterOver(database, 2, () => W1);
    const second = limiterOver(database, 2, () => W1);

    expect((await first.check('ip:1')).allowed).toBe(true);
    expect((await second.check('ip:1')).allowed).toBe(true);
    const refused = await first.check('ip:1');
    expect(refused.allowed).toBe(false);
    expect(refused.remaining).toBe(0);
    expect(refused.retryAfter).toBe(Math.ceil(WINDOW / 1000));
  });

  it('lets a throttled caller back in at the next window', async () => {
    const database = freshDatabase();
    let at = W1;
    const limiter = limiterOver(database, 1, () => at);

    expect((await limiter.check('ip:1')).allowed).toBe(true);
    // Refused calls still count, and that is fine: the window ends at a fixed
    // time, so charging them cannot extend the block.
    for (let i = 0; i < 5; i += 1) expect((await limiter.check('ip:1')).allowed).toBe(false);

    at = W2;
    expect((await limiter.check('ip:1')).allowed).toBe(true);
  });

  it('reports remaining from the store, not from local state', async () => {
    const database = freshDatabase();
    const writer = limiterOver(database, 5, () => W1);
    const reader = limiterOver(database, 5, () => W1);

    await writer.check('ip:1');
    await writer.check('ip:1');

    expect(await reader.remaining('ip:1')).toBe(3);
    expect(await reader.remaining('ip:never-seen')).toBe(5);
  });

  it('scopes keys by endpoint id, as the policy says', async () => {
    const database = freshDatabase();
    const limiter = limiterOver(database, 1, () => W1);

    expect((await limiter.check('ip:1', 'login')).allowed).toBe(true);
    expect((await limiter.check('ip:1', 'signup')).allowed).toBe(true);
    expect((await limiter.check('ip:1', 'login')).allowed).toBe(false);
  });
});
