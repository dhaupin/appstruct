import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { money } from '../money.js';
import { storeConformance } from '../conformance.js';
import type { PaymentStore } from '../store.js';
import { DuplicateIdempotencyKeyError, VersionConflictError } from '../store.js';
import type { Payment } from '../store.js';
import { D1_DDL, createD1Store, type D1Database, type D1PreparedStatement, type D1Result } from './index.js';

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
 * A D1 binding over `node:sqlite`. Not a mock of the store: the SQL, the UNIQUE
 * constraint and the `WHERE version = ?` guard all run in a real SQLite engine,
 * which is what makes the conformance suite mean something here.
 */
function d1Over(database: DatabaseSync): D1Database {
  const statement = (sql: string, values: unknown[]): D1PreparedStatement => ({
    bind: (...next: unknown[]) => statement(sql, next),
    async first<T>(column?: string): Promise<T | null> {
      const row = database.prepare(sql).get(...(values as never[])) as Record<string, unknown> | undefined;
      if (row === undefined) return null;
      return (column ? row[column] : row) as T;
    },
    async all<T>(): Promise<D1Result<T>> {
      const results = database.prepare(sql).all(...(values as never[])) as T[];
      return { results, success: true };
    },
    async run(): Promise<D1Result<unknown>> {
      const info = database.prepare(sql).run(...(values as never[]));
      return { success: true, meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) } };
    },
  });
  return { prepare: (sql: string) => statement(sql, []) };
}

function freshStore(): PaymentStore {
  return createD1Store(d1Over(freshDatabase()));
}

function freshDatabase(): DatabaseSync {
  const database = new Sqlite(':memory:');
  database.exec(D1_DDL);
  return database;
}

/** The same store, with a counter so a test can see how many statements a call makes. */
function freshStoreWithStatements(): { store: PaymentStore; statements: () => number } {
  const database = new Sqlite(':memory:');
  database.exec(D1_DDL);
  const inner = d1Over(database);
  let count = 0;
  const store = createD1Store({
    prepare(sql: string) {
      count += 1;
      return inner.prepare(sql);
    },
  });
  return { store, statements: () => count };
}

function makePayment(overrides: Partial<Parameters<PaymentStore['insert']>[0]> = {}) {
  return {
    id: 'pay_1',
    status: 'created' as const,
    amount: money(1_000, 'USD'),
    refunded: money(0, 'USD'),
    version: 1,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    idempotencyKey: 'order-1',
    ...overrides,
  };
}

describe('the D1 store', () => {
  for (const testCase of storeConformance(() => freshStore())) {
    it(testCase.name, async () => {
      await testCase.run(freshStore());
    });
  }

  it('lets SQLite refuse a duplicate idempotency key, not a read-then-write', async () => {
    const store = freshStore();
    await store.insert(makePayment());

    await expect(store.insert(makePayment({ id: 'pay_2' }))).rejects.toThrow(DuplicateIdempotencyKeyError);
  });

  it('refuses a stale writer and reports the version it lost to', async () => {
    const store = freshStore();
    const created = makePayment();
    await store.insert(created);

    const first = await store.update({ ...created, status: 'processing', updatedAt: 2 }, 1);
    expect(first.version).toBe(2);

    await expect(store.update({ ...created, status: 'succeeded', updatedAt: 3 }, 1)).rejects.toThrow(VersionConflictError);
  });

  it('assigns ledger seq per payment, starting at 1, and never rewrites', async () => {
    const store = freshStore();
    await store.insert(makePayment());
    await store.insert(makePayment({ id: 'pay_2', idempotencyKey: 'order-2' }));

    const a = await store.append({ paymentId: 'pay_1', at: 1, type: 'payment.created', data: { a: 1 } });
    const b = await store.append({ paymentId: 'pay_1', at: 2, type: 'payment.processing', data: null });
    const c = await store.append({ paymentId: 'pay_2', at: 3, type: 'payment.created', data: {} });

    expect([a.seq, b.seq, c.seq]).toEqual([1, 2, 1]);
    expect((await store.ledger('pay_1')).map((entry) => entry.type)).toEqual(['payment.created', 'payment.processing']);
    expect((await store.ledger('pay_2'))).toHaveLength(1);
  });

  it('round-trips metadata and the provider reference', async () => {
    const store = freshStore();
    await store.insert(makePayment({ providerRef: 'cs_1', metadata: { order: 'A-1', locale: 'en-GB' } }));

    const found = await store.get('pay_1');
    expect(found?.providerRef).toBe('cs_1');
    expect(found?.metadata).toEqual({ order: 'A-1', locale: 'en-GB' });
  });

  it('reads a payment with no provider reference without inventing one', async () => {
    const store = freshStore();
    await store.insert(makePayment());

    const found = await store.get('pay_1');
    expect(found?.providerRef).toBeUndefined();
    expect('providerRef' in (found ?? {})).toBe(false);
  });
});

describe('the D1 store under concurrent appends', () => {
  it('returns each caller the seq it wrote, not the latest row', async () => {
    const { store } = freshStoreWithStatements();
    await store.insert(makePayment());

    const entries = await Promise.all(
      Array.from({ length: 20 }, (_, i) => store.append({ paymentId: 'pay_1', at: i, type: 'tick', data: { i } })),
    );

    expect(entries.map((entry) => entry.seq).sort((a, b) => a - b)).toEqual(
      Array.from({ length: 20 }, (_, i) => i + 1),
    );
    expect(new Set(entries.map((entry) => entry.seq)).size).toBe(20);

    // Each returned entry carries its own payload, so a seq from another caller
    // would show up here as a mismatch.
    for (const entry of entries) {
      expect(entry.data).toEqual({ i: (entry.seq ?? 0) - 1 });
    }

    const ledger = await store.ledger('pay_1');
    expect(ledger.map((entry) => entry.seq)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    expect(ledger.map((entry) => entry.data)).toEqual(entries.sort((a, b) => a.seq - b.seq).map((entry) => entry.data));
  });

  it('appends in one statement, which is what makes the read-back impossible', async () => {
    const { store, statements } = freshStoreWithStatements();
    await store.insert(makePayment());
    const before = statements();

    await store.append({ paymentId: 'pay_1', at: 1, type: 'tick', data: null });

    expect(statements() - before).toBe(1);
  });
});

describe('the D1 store under concurrent updates', () => {
  it('lets exactly one writer win a version, and returns the row that writer wrote', async () => {
    const { store } = freshStoreWithStatements();
    await store.insert(makePayment());

    const outcomes = await Promise.allSettled(
      Array.from({ length: 8 }, (_, i) =>
        store.update(
          {
            ...makePayment({ status: 'processing', updatedAt: 1_700_000_000_100 + i }),
          },
          1,
        ),
      ),
    );

    const winners = outcomes.filter((outcome) => outcome.status === 'fulfilled');
    const losers = outcomes.filter((outcome) => outcome.status === 'rejected');
    expect(winners).toHaveLength(1);
    expect(losers).toHaveLength(7);
    for (const loser of losers) {
      expect((loser as PromiseRejectedResult).reason).toBeInstanceOf(VersionConflictError);
    }

    const won = (winners[0] as PromiseFulfilledResult<Payment>).value;
    expect(won.version).toBe(2);
    const stored = await store.get('pay_1');
    expect(stored?.version).toBe(2);
    expect(won).toEqual(stored);
  });

  it('updates in one statement, so there is no read-back to race', async () => {
    const { store, statements } = freshStoreWithStatements();
    await store.insert(makePayment());
    const before = statements();

    await store.update({ ...makePayment({ status: 'processing' }) }, 1);

    expect(statements() - before).toBe(1);
  });

  it('returns the version it assigned, not a later writer’s', async () => {
    const { store } = freshStoreWithStatements();
    await store.insert(makePayment());

    const first = await store.update({ ...makePayment({ status: 'processing', updatedAt: 2_000 }) }, 1);
    const second = await store.update({ ...makePayment({ status: 'succeeded', updatedAt: 3_000 }) }, 2);

    expect(first.version).toBe(2);
    expect(first.status).toBe('processing');
    expect(first.updatedAt).toBe(2_000);
    expect(second.version).toBe(3);
    expect(second.status).toBe('succeeded');
    expect(second.updatedAt).toBe(3_000);
  });
});

describe('the D1 DDL as the last line of defence', () => {
  it('refuses an UPDATE of a ledger row', async () => {
    const database = freshDatabase();
    const store = createD1Store(d1Over(database));
    await store.insert(makePayment());
    await store.append({ paymentId: 'pay_1', at: 1, type: 'tick', data: null });

    expect(() =>
      database.prepare("UPDATE payment_ledger SET type = 'rewritten' WHERE payment_id = 'pay_1'").run(),
    ).toThrow(/append-only/);
    expect((await store.ledger('pay_1'))[0].type).toBe('tick');
  });

  it('refuses a DELETE from the ledger', async () => {
    const database = freshDatabase();
    const store = createD1Store(d1Over(database));
    await store.insert(makePayment());
    await store.append({ paymentId: 'pay_1', at: 1, type: 'tick', data: null });

    expect(() => database.prepare("DELETE FROM payment_ledger WHERE payment_id = 'pay_1'").run()).toThrow(/append-only/);
    expect(await store.ledger('pay_1')).toHaveLength(1);
  });

  it('refuses an over-refund written straight past the store', async () => {
    const database = freshDatabase();
    const store = createD1Store(d1Over(database));
    await store.insert(makePayment());

    expect(() =>
      database.prepare("UPDATE payments SET refunded = 2000 WHERE id = 'pay_1'").run(),
    ).toThrow(/payments_refund_within_amount/);
    expect((await store.get('pay_1'))?.refunded.amount).toBe(0);
  });

  it('refuses a negative refund at the column', async () => {
    const database = freshDatabase();
    const store = createD1Store(d1Over(database));
    await store.insert(makePayment());

    expect(() => database.prepare("UPDATE payments SET refunded = -1 WHERE id = 'pay_1'").run()).toThrow(
      /CHECK constraint failed/,
    );
  });

  it('applies twice without error, because the DDL is data and not a migration', () => {
    const database = freshDatabase();
    expect(() => database.exec(D1_DDL)).not.toThrow();
  });
});
