import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import type { QueryResult } from './index.js';
import { migrate, type MigrationExecutor, type MigrationFile } from './migrate.js';
import {
  SchemaDriftError,
  assertSchemaMatches,
  diffSchema,
  normaliseDdl,
  schemaShape,
} from './migrate-sqlite.js';

// Real SQLite, required at runtime because `node:sqlite` is newer than the
// bundler's builtin list. Parity is a claim about `sqlite_master`, so a recorder
// of SQL strings would prove nothing.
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

function executorFor(database: SqliteDb): MigrationExecutor {
  return {
    async query<Row>(sql: string, params: readonly unknown[] = []): Promise<QueryResult<Row>> {
      const statement = database.prepare(sql);
      if (/^\s*(select|pragma)/i.test(sql)) {
        const rows = statement.all(...(params as never[])) as Row[];
        return { rows, rowCount: rows.length };
      }
      const info = statement.run(...(params as never[]));
      return { rows: [], rowCount: Number(info.changes) };
    },
    async exec(sql: string): Promise<void> {
      database.exec(sql);
    },
  };
}

function freshDatabase(): { db: SqliteDb; executor: MigrationExecutor } {
  const db = new DatabaseSync(':memory:');
  return { db, executor: executorFor(db) };
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id    TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE
);
CREATE INDEX IF NOT EXISTS users_email_idx ON users (email);
`;

const MIGRATIONS: MigrationFile[] = [
  {
    name: '0001_users.sql',
    sql: `CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE);
          CREATE INDEX IF NOT EXISTS users_email_idx ON users (email);`,
  },
];

async function builtFrom(files: readonly MigrationFile[]): Promise<{ db: SqliteDb; executor: MigrationExecutor }> {
  const fresh = freshDatabase();
  await migrate({ db: fresh.executor, files, mode: 'apply' });
  return fresh;
}

async function schemaFrom(sql: string): Promise<{ db: SqliteDb; executor: MigrationExecutor }> {
  const fresh = freshDatabase();
  fresh.db.exec(sql);
  return fresh;
}

describe('schemaShape', () => {
  it('reads tables and indexes, sorted', async () => {
    const { executor } = await schemaFrom(SCHEMA_SQL);
    const shape = await schemaShape(executor);

    expect(shape.map((object) => `${object.type}:${object.name}`)).toEqual(['index:users_email_idx', 'table:users']);
    expect(shape.find((object) => object.type === 'index')?.table).toBe('users');
  });

  it('excludes the migration ledger and sqlite internals', async () => {
    const { executor } = await builtFrom(MIGRATIONS);
    const shape = await schemaShape(executor);

    expect(shape.some((object) => object.name === '_migrations')).toBe(false);
    expect(shape.some((object) => object.name.startsWith('sqlite_'))).toBe(false);
  });

  it('honours an explicit exclusion list', async () => {
    const { executor } = await schemaFrom(`${SCHEMA_SQL}\nCREATE TABLE scratch (id TEXT);`);
    const shape = await schemaShape(executor, { exclude: ['_migrations', 'scratch'] });

    expect(shape.some((object) => object.name === 'scratch')).toBe(false);
  });
});

describe('normaliseDdl', () => {
  it('treats case, quoting, whitespace and IF NOT EXISTS as cosmetic', () => {
    const a = 'CREATE TABLE IF NOT EXISTS "users" (\n  id TEXT PRIMARY KEY\n)';
    const b = 'create table users ( id   text primary key );';

    expect(normaliseDdl(a)).toBe(normaliseDdl(b));
  });

  it('does not hide a real difference', () => {
    expect(normaliseDdl('CREATE TABLE users (id TEXT)')).not.toBe(normaliseDdl('CREATE TABLE users (id INTEGER)'));
  });
});

describe('diffSchema', () => {
  it('reports nothing for a matching pair', async () => {
    const fresh = await schemaFrom(SCHEMA_SQL);
    const built = await builtFrom(MIGRATIONS);

    expect(diffSchema(await schemaShape(fresh.executor), await schemaShape(built.executor))).toEqual([]);
  });

  it('names a table the migrations build and schema.sql does not', async () => {
    const fresh = await schemaFrom(SCHEMA_SQL);
    const built = await builtFrom([
      ...MIGRATIONS,
      { name: '0002_orders.sql', sql: 'CREATE TABLE orders (id TEXT PRIMARY KEY);' },
    ]);

    const differences = diffSchema(await schemaShape(fresh.executor), await schemaShape(built.executor));

    expect(differences).toHaveLength(1);
    expect(differences[0]).toMatchObject({ kind: 'missing from schema', type: 'table', name: 'orders' });
  });

  it('names a table only schema.sql has', async () => {
    const fresh = await schemaFrom(`${SCHEMA_SQL}\nCREATE TABLE legacy (id TEXT);`);
    const built = await builtFrom(MIGRATIONS);

    const differences = diffSchema(await schemaShape(fresh.executor), await schemaShape(built.executor));

    expect(differences).toHaveLength(1);
    expect(differences[0]).toMatchObject({ kind: 'only in schema', type: 'table', name: 'legacy' });
  });

  it('names a changed column, and shows both DDL strings', async () => {
    const fresh = await schemaFrom(SCHEMA_SQL);
    const built = await builtFrom([
      {
        name: '0001_users.sql',
        sql: `CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT NOT NULL);
              CREATE INDEX IF NOT EXISTS users_email_idx ON users (email);`,
      },
    ]);

    const differences = diffSchema(await schemaShape(fresh.executor), await schemaShape(built.executor));

    expect(differences).toHaveLength(1);
    expect(differences[0].kind).toBe('different DDL');
    expect(differences[0].name).toBe('users');
    expect(differences[0].expected).toContain('UNIQUE');
    expect(differences[0].actual).not.toContain('UNIQUE');
  });

  it('names a changed index', async () => {
    const fresh = await schemaFrom(SCHEMA_SQL);
    const built = await builtFrom([
      {
        name: '0001_users.sql',
        sql: `CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE);
              CREATE INDEX IF NOT EXISTS users_email_idx ON users (email, id);`,
      },
    ]);

    const differences = diffSchema(await schemaShape(fresh.executor), await schemaShape(built.executor));

    expect(differences).toHaveLength(1);
    expect(differences[0]).toMatchObject({ kind: 'different DDL', type: 'index', name: 'users_email_idx' });
  });

  it('reports every difference, not the first', async () => {
    const fresh = await schemaFrom(SCHEMA_SQL);
    const built = await builtFrom([
      ...MIGRATIONS,
      { name: '0002_orders.sql', sql: 'CREATE TABLE orders (id TEXT PRIMARY KEY);' },
      { name: '0003_items.sql', sql: 'CREATE TABLE items (id TEXT PRIMARY KEY);' },
    ]);

    expect(diffSchema(await schemaShape(fresh.executor), await schemaShape(built.executor))).toHaveLength(2);
  });
});

describe('assertSchemaMatches', () => {
  it('passes silently for a matching pair', async () => {
    const fresh = await schemaFrom(SCHEMA_SQL);
    const built = await builtFrom(MIGRATIONS);

    expect(() => assertSchemaMatches([], [])).not.toThrow();
    const freshShape = await schemaShape(fresh.executor);
    const builtShape = await schemaShape(built.executor);
    expect(() => assertSchemaMatches(freshShape, builtShape)).not.toThrow();
  });

  it('throws SchemaDriftError naming the table, the way a fresh-install gate needs', async () => {
    const fresh = await schemaFrom(SCHEMA_SQL);
    const built = await builtFrom([
      ...MIGRATIONS,
      { name: '0002_orders.sql', sql: 'CREATE TABLE orders (id TEXT PRIMARY KEY);' },
    ]);

    const freshShape = await schemaShape(fresh.executor);
    const builtShape = await schemaShape(built.executor);

    let thrown: unknown = null;
    try {
      assertSchemaMatches(freshShape, builtShape);
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(SchemaDriftError);
    const error = thrown as SchemaDriftError;
    expect(error.differences).toHaveLength(1);
    expect(error.message).toContain('missing from schema: table orders');
    expect(error.message).toContain('CREATE TABLE orders');
  });

  it('reports a real-world drift: a migration adds a column, schema.sql does not', async () => {
    const fresh = await schemaFrom('CREATE TABLE notes (id TEXT PRIMARY KEY);');
    const built = await builtFrom([
      { name: '0001_notes.sql', sql: 'CREATE TABLE notes (id TEXT PRIMARY KEY);' },
      { name: '0002_note_body.sql', sql: 'ALTER TABLE notes ADD COLUMN body TEXT;' },
    ]);

    const freshShape = await schemaShape(fresh.executor);
    const builtShape = await schemaShape(built.executor);

    expect(() => assertSchemaMatches(freshShape, builtShape)).toThrow(SchemaDriftError);
    expect(diffSchema(freshShape, builtShape)[0].actual).toContain('body');
  });
});
