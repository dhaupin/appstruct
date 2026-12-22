import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import type { QueryResult } from './index.js';
import {
  MigrationError,
  assertMigrationNames,
  checksum,
  migrate,
  type MigrationExecutor,
  type MigrationFile,
} from './migrate.js';

// Real SQLite, required at runtime because `node:sqlite` is newer than the
// bundler's builtin list. The runner is mechanism, so the test gives it a real
// engine rather than a recorder of SQL strings.
type SqliteDb = {
  exec(sql: string): void;
  prepare(sql: string): {
    all(...values: unknown[]): Record<string, unknown>[];
    run(...values: unknown[]): { changes: number | bigint };
  };
};
const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as {
  DatabaseSync: new (path: string) => SqliteDb;
};

function openDb(): SqliteDb {
  return new DatabaseSync(':memory:');
}

function executorFor(database: SqliteDb): MigrationExecutor {
  return {
    async query<Row>(sql: string, params: readonly unknown[] = []): Promise<QueryResult<Row>> {
      const statement = database.prepare(sql);
      const isRead = /^\s*(select|pragma)/i.test(sql);
      if (isRead) {
        const rows = statement.all(...(params as never[])) as Row[];
        return { rows, rowCount: rows.length };
      }
      const info = statement.run(...(params as never[]));
      return { rows: [], rowCount: Number(info.changes) };
    },
    async exec(sql: string) {
      database.exec(sql);
    },
  };
}

const migrations: MigrationFile[] = [
  { name: '0001_init.sql', sql: 'CREATE TABLE notes (id TEXT PRIMARY KEY, body TEXT NOT NULL);' },
  { name: '0002_tags.sql', sql: 'CREATE TABLE tags (id TEXT PRIMARY KEY, label TEXT NOT NULL);' },
  { name: '0003_index.sql', sql: 'CREATE INDEX notes_body ON notes (body);' },
];

function ledger(database: SqliteDb) {
  return database
    .prepare('SELECT name, checksum FROM _migrations ORDER BY name')
    .all() as Array<{ name: string; checksum: string }>;
}

function tables(database: SqliteDb): string[] {
  return (
    database
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
      .all() as Array<{ name: string }>
  ).map((row) => row.name);
}

describe('the migration runner', () => {
  it('applies pending files in lexical order and records each one', async () => {
    const database = openDb();
    const report = await migrate({ db: executorFor(database), files: migrations, now: () => 1_700_000_000_000 });

    expect(report.applied).toEqual(['0001_init.sql', '0002_tags.sql', '0003_index.sql']);
    expect(report.pending).toEqual([]);
    expect(tables(database)).toEqual(['_migrations', 'notes', 'tags']);
    expect(ledger(database).map((row) => row.name)).toEqual([
      '0001_init.sql',
      '0002_tags.sql',
      '0003_index.sql',
    ]);
    expect(ledger(database)[0].checksum).toBe(checksum(migrations[0].sql));
  });

  it('applies nothing twice, so a second run is a no-op', async () => {
    const database = openDb();
    const db = executorFor(database);
    await migrate({ db, files: migrations });
    const second = await migrate({ db, files: migrations, now: () => 2 });

    expect(second.applied).toEqual([]);
    expect(second.upToDate).toBe(3);
    expect(ledger(database)).toHaveLength(3);
  });

  it('applies only what is new when the history grows', async () => {
    const database = openDb();
    const db = executorFor(database);
    await migrate({ db, files: migrations.slice(0, 2) });

    const report = await migrate({ db, files: migrations });
    expect(report.applied).toEqual(['0003_index.sql']);
    expect(report.upToDate).toBe(2);
  });

  it('refuses a changed migration by name instead of skipping it', async () => {
    const database = openDb();
    const db = executorFor(database);
    await migrate({ db, files: migrations });

    const edited = migrations.map((file) =>
      file.name === '0002_tags.sql' ? { ...file, sql: 'CREATE TABLE tags (id TEXT PRIMARY KEY, label TEXT);' } : file,
    );

    await expect(migrate({ db, files: edited })).rejects.toThrow(MigrationError);
    await expect(migrate({ db, files: edited })).rejects.toThrow(/0002_tags\.sql changed after being applied/);
  });

  it('refuses a changed migration before applying the ones that are still pending', async () => {
    const database = openDb();
    const db = executorFor(database);
    await migrate({ db, files: migrations.slice(0, 1) });

    const edited = [
      { name: '0001_init.sql', sql: 'CREATE TABLE notes (id TEXT PRIMARY KEY);' },
      migrations[1],
    ];
    await expect(migrate({ db, files: edited })).rejects.toThrow(/changed after being applied/);
    expect(tables(database)).not.toContain('tags');
  });

  it('leaves the ledger at the last good step when a migration fails', async () => {
    const database = openDb();
    const db = executorFor(database);
    const broken = [...migrations.slice(0, 2), { name: '0003_broken.sql', sql: 'CREATE TABLE (' }];

    await expect(migrate({ db, files: broken })).rejects.toThrow(/0003_broken\.sql failed/);
    expect(ledger(database).map((row) => row.name)).toEqual(['0001_init.sql', '0002_tags.sql']);
  });

  it('reports what is pending without applying it', async () => {
    const database = openDb();
    const db = executorFor(database);
    await migrate({ db, files: migrations.slice(0, 1) });

    const report = await migrate({ db, files: migrations, mode: 'plan' });
    expect(report.applied).toEqual([]);
    expect(report.pending).toEqual(['0002_tags.sql', '0003_index.sql']);
    expect(tables(database)).toEqual(['_migrations', 'notes']);
  });

  it('check passes on an up-to-date database and refuses a pending one', async () => {
    const database = openDb();
    const db = executorFor(database);
    await migrate({ db, files: migrations });

    const report = await migrate({ db, files: migrations, mode: 'check' });
    expect(report.pending).toEqual([]);

    await expect(migrate({ db, files: [...migrations, { name: '0004_more.sql', sql: 'SELECT 1;' }], mode: 'check' })).rejects.toThrow(
      /0004_more\.sql/,
    );
  });

  it('refuses a name whose order is undefined', async () => {
    const database = openDb();
    const db = executorFor(database);

    await expect(migrate({ db, files: [{ name: 'init.sql', sql: 'SELECT 1;' }] })).rejects.toThrow(
      /does not match NNNN_name\.sql/,
    );
    await expect(migrate({ db, files: [{ name: '0001_init.SQL', sql: 'SELECT 1;' }] })).rejects.toThrow(
      /does not match NNNN_name\.sql/,
    );
    expect(tables(database)).toEqual([]);
  });

  it('refuses the same file twice', () => {
    expect(() => assertMigrationNames([migrations[0], migrations[0]])).toThrow(/listed twice/);
  });

  it('refuses a table name that is not a table name', async () => {
    const database = openDb();
    const db = executorFor(database);

    await expect(
      migrate({ db, files: migrations, table: '_migrations; DROP TABLE notes' }),
    ).rejects.toThrow(/is not a table name/);
    await expect(migrate({ db, files: migrations, table: '1_ledger' })).rejects.toThrow(/is not a table name/);
  });

  it('builds the same shape on a fresh database as on a migrated one', async () => {
    const migrated = openDb();
    const db = executorFor(migrated);
    await migrate({ db, files: migrations });
    // A second pass over an already-migrated database must not change the shape.
    await migrate({ db, files: migrations });

    const fresh = openDb();
    await migrate({ db: executorFor(fresh), files: migrations });

    const shape = (database: SqliteDb) =>
      (
        database
          .prepare(
            `SELECT type, name, sql FROM sqlite_master
              WHERE type IN ('table', 'index') AND name NOT LIKE 'sqlite_%' AND name <> '_migrations'
              ORDER BY type, name`,
          )
          .all() as Array<{ type: string; name: string; sql: string }>
      ).map((row) => ({ type: row.type, name: row.name, sql: row.sql.replace(/\s+/g, ' ').trim() }));

    expect(shape(migrated)).toEqual(shape(fresh));
  });

  it('honours a custom ledger table', async () => {
    const database = openDb();
    const report = await migrate({ db: executorFor(database), files: migrations, table: 'schema_history' });

    expect(report.table).toBe('schema_history');
    expect(tables(database)).toContain('schema_history');
    expect(tables(database)).not.toContain('_migrations');
  });

  it('uses the same checksum as the ledger it replaces', () => {
    // FNV-1a of an empty string is the offset basis, which is what pins the
    // algorithm: a digest change here would read every applied migration as
    // edited.
    expect(checksum('')).toBe('811c9dc5');
    expect(checksum('SELECT 1;')).toHaveLength(8);
  });
});
