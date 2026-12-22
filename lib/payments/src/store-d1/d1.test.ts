import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { money } from '../money.js';
import { storeConformance } from '../conformance.js';
import type { PaymentStore } from '../store.js';
import { DuplicateIdempotencyKeyError, VersionConflictError } from '../store.js';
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
  const database = new Sqlite(':memory:');
  database.exec(D1_DDL);
  return createD1Store(d1Over(database));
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
