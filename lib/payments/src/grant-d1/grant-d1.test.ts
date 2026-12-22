import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { grantConformance } from '../grant-conformance.js';
import type { Grant, GrantStore } from '../grant.js';
import type { D1Database, D1PreparedStatement, D1Result } from '../store-d1/index.js';
import { GRANT_DDL, createD1GrantStore } from './index.js';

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
  database.exec(GRANT_DDL);
  return database;
}

function freshStore(): GrantStore {
  return createD1GrantStore(d1Over(freshDatabase()));
}

const grant = (overrides: Partial<Grant> = {}): Grant => ({
  id: 'grant_1',
  subject: 'user_1',
  kind: 'subscription',
  status: 'active',
  paymentId: 'pay_1',
  periodEnd: 2_000,
  version: 1,
  ...overrides,
});

describe('createD1GrantStore', () => {
  for (const testCase of grantConformance(() => freshStore())) {
    it(testCase.name, () => testCase.run());
  }

  it('inserts in one statement', async () => {
    const counter = { statements: 0 };
    const store = createD1GrantStore(d1Over(freshDatabase(), counter));

    await store.insert(grant());
    expect(counter.statements).toBe(1);
  });

  it('updates in one statement', async () => {
    const database = freshDatabase();
    const store = createD1GrantStore(d1Over(database));
    await store.insert(grant());

    const current = (await store.get('grant_1'))!;
    const counter = { statements: 0 };
    const counted = createD1GrantStore(d1Over(database, counter));

    const updated = await counted.update({ ...current, status: 'canceled' }, current.version);

    expect(updated.status).toBe('canceled');
    expect(counter.statements).toBe(1);
  });

  it('refuses a subscription with no period end, at the database', () => {
    const database = freshDatabase();
    expect(() =>
      database
        .prepare(
          "INSERT INTO grants (id, subject, kind, status, payment_id, period_end, metadata, version) VALUES ('g','u','subscription','active',NULL,NULL,NULL,1)",
        )
        .run(),
    ).toThrow(/grants_subscription_has_period/);
  });

  it('refuses a license that is past due, at the database', () => {
    const database = freshDatabase();
    expect(() =>
      database
        .prepare(
          "INSERT INTO grants (id, subject, kind, status, payment_id, period_end, metadata, version) VALUES ('g','u','license','past_due',NULL,NULL,NULL,1)",
        )
        .run(),
    ).toThrow(/grants_license_not_past_due/);
  });

  it('refuses an unknown kind or status, at the database', () => {
    const database = freshDatabase();
    expect(() =>
      database
        .prepare(
          "INSERT INTO grants (id, subject, kind, status, payment_id, period_end, metadata, version) VALUES ('g','u','rental','active',NULL,NULL,NULL,1)",
        )
        .run(),
    ).toThrow(/CHECK constraint failed/);
    expect(() =>
      database
        .prepare(
          "INSERT INTO grants (id, subject, kind, status, payment_id, period_end, metadata, version) VALUES ('g','u','license','refunded',NULL,NULL,NULL,1)",
        )
        .run(),
    ).toThrow(/CHECK constraint failed/);
  });

  it('stores a license with no period end and no payment', async () => {
    const store = freshStore();
    await store.insert(grant({ kind: 'license', periodEnd: undefined, paymentId: undefined }));

    const found = (await store.get('grant_1'))!;
    expect(found.kind).toBe('license');
    expect(found.periodEnd).toBeUndefined();
    expect(found.paymentId).toBeUndefined();
  });

  it('keeps metadata as strings through a round trip', async () => {
    const store = freshStore();
    await store.insert(grant({ metadata: { tier: 'pro', sites: '20' } }));

    expect((await store.get('grant_1'))!.metadata).toEqual({ tier: 'pro', sites: '20' });
  });

  it('applies the DDL twice without error', () => {
    const database = freshDatabase();
    expect(() => database.exec(GRANT_DDL)).not.toThrow();
  });
});
