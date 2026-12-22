/**
 * The migration runner: mechanism, not schema.
 *
 * `@creadev.org/db` refuses migrations because a library that owns your tables
 * is a framework. Applying an ordered set of SQL files and recording what has
 * already run knows no table name, so it lives here instead: the app keeps its
 * schema, and this keeps the bookkeeping.
 *
 * The port is the same `Connection` shape the pool already speaks, so a pool, a
 * single connection and a D1 binding behind a shim all work unchanged.
 */

import type { QueryResult } from './index.js';

/** One migration. `name` is the file name, `sql` is the file's contents. */
export interface MigrationFile {
  readonly name: string;
  readonly sql: string;
}

/**
 * What the runner needs. `query` carries the ledger; `exec` runs a migration
 * script, which may hold several statements. A driver whose `query` accepts only
 * one statement should supply `exec`; otherwise a multi-statement file fails at
 * the first boundary and the error names the file.
 */
export interface MigrationExecutor {
  query<Row = Record<string, unknown>>(sql: string, params?: readonly unknown[]): Promise<QueryResult<Row>>;
  exec?(sql: string): Promise<void>;
}

/**
 * `apply` writes; `plan` reports and writes only the ledger; `check` is `plan`
 * plus a refusal, for a CI gate.
 */
export type MigrateMode = 'apply' | 'plan' | 'check';

export interface MigrateOptions {
  db: MigrationExecutor;
  files: readonly MigrationFile[];
  /** Ledger table. Default `_migrations`, which is the table already in use. */
  table?: string;
  mode?: MigrateMode;
  now?: () => number;
}

export interface MigrateReport {
  readonly mode: MigrateMode;
  readonly table: string;
  /** Files applied by this call, in order. */
  readonly applied: readonly string[];
  /** Files still pending when the call returned. Empty after a successful `apply`. */
  readonly pending: readonly string[];
  /** Applied files whose contents changed since. Always a refusal. */
  readonly changed: readonly string[];
  /** Files already applied before this call. */
  readonly upToDate: number;
}

export const DEFAULT_MIGRATIONS_TABLE = '_migrations';

/** `NNNN_name.sql`. Anything else sorts unpredictably, so it is refused. */
const MIGRATION_NAME = /^(\d{4})_([A-Za-z0-9._-]+)\.sql$/;
/** A table name is interpolated into SQL, never parameterised. */
const TABLE_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/;

export type MigrationErrorCode =
  | 'MIGRATION_NAME_INVALID'
  | 'MIGRATION_TABLE_INVALID'
  | 'MIGRATION_CHANGED'
  | 'MIGRATION_PENDING'
  | 'MIGRATION_FAILED';

export class MigrationError extends Error {
  constructor(readonly code: MigrationErrorCode, message: string, readonly file?: string) {
    super(message);
    this.name = 'MigrationError';
  }
}

/**
 * FNV-1a, deliberately, not a cryptographic digest: it catches an accidental
 * edit to an applied file, which is the failure this prevents, and it is the
 * algorithm the ledger it replaces already used. Switching would make every
 * applied migration in a live database read as changed.
 */
export function checksum(sql: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < sql.length; i++) {
    hash ^= sql.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

function ledgerDdl(table: string): string {
  return `CREATE TABLE IF NOT EXISTS ${table} (
  name       TEXT PRIMARY KEY,
  applied_at INTEGER NOT NULL,
  checksum   TEXT NOT NULL
)`;
}

function assertTable(table: string): string {
  if (!TABLE_NAME.test(table)) {
    throw new MigrationError('MIGRATION_TABLE_INVALID', `migrate: ${JSON.stringify(table)} is not a table name`);
  }
  return table;
}

/** Refuse a name that would sort unpredictably, before anything is applied. */
export function assertMigrationNames(files: readonly MigrationFile[]): void {
  const seen = new Set<string>();
  for (const file of files) {
    if (!MIGRATION_NAME.test(file.name)) {
      throw new MigrationError(
        'MIGRATION_NAME_INVALID',
        `migrate: ${JSON.stringify(file.name)} does not match NNNN_name.sql, so its order is not defined`,
        file.name,
      );
    }
    if (seen.has(file.name)) {
      throw new MigrationError('MIGRATION_NAME_INVALID', `migrate: ${file.name} is listed twice`, file.name);
    }
    seen.add(file.name);
  }
}

function inLexicalOrder(files: readonly MigrationFile[]): MigrationFile[] {
  return [...files].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

interface LedgerRow {
  name: string;
  checksum: string;
}

export async function migrate(options: MigrateOptions): Promise<MigrateReport> {
  const { db, files, mode = 'apply', now = Date.now } = options;
  const table = assertTable(options.table ?? DEFAULT_MIGRATIONS_TABLE);
  assertMigrationNames(files);

  const ordered = inLexicalOrder(files);
  await db.query(ledgerDdl(table));

  const { rows } = await db.query<LedgerRow>(`SELECT name, checksum FROM ${table}`);
  const appliedChecksums = new Map(rows.map((row) => [row.name, row.checksum]));

  const changed = ordered
    .filter((file) => appliedChecksums.has(file.name) && appliedChecksums.get(file.name) !== checksum(file.sql))
    .map((file) => file.name);

  if (changed.length > 0) {
    throw new MigrationError(
      'MIGRATION_CHANGED',
      `migrate: ${changed.join(', ')} changed after being applied. Databases that already ran it cannot follow, ` +
        `so this is a new migration, not an edit`,
      changed[0],
    );
  }

  const pending = ordered.filter((file) => !appliedChecksums.has(file.name));
  const upToDate = ordered.length - pending.length;

  if (mode === 'check' && pending.length > 0) {
    throw new MigrationError(
      'MIGRATION_PENDING',
      `migrate: ${pending.length} migration(s) not applied: ${pending.map((file) => file.name).join(', ')}`,
      pending[0].name,
    );
  }

  const applied: string[] = [];
  if (mode === 'apply') {
    const exec = db.exec?.bind(db) ?? (async (sql: string) => void (await db.query(sql)));
    for (const file of pending) {
      try {
        await exec(file.sql);
        await db.query(`INSERT INTO ${table} (name, applied_at, checksum) VALUES (?, ?, ?)`, [
          file.name,
          now(),
          checksum(file.sql),
        ]);
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        throw new MigrationError(
          'MIGRATION_FAILED',
          `migrate: ${file.name} failed: ${reason}. Earlier migrations stay applied; this one is not recorded`,
          file.name,
        );
      }
      applied.push(file.name);
    }
  }

  return {
    mode,
    table,
    applied,
    pending: mode === 'apply' ? [] : pending.map((file) => file.name),
    changed,
    upToDate,
  };
}
