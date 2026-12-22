/**
 * `@creadev.org/db/migrate/sqlite`
 *
 * Schema parity for a SQLite tree: does `schema.sql` still build the shape the
 * migration history builds?
 *
 * `migrate({ mode: 'check' })` answers a different question. It reports pending
 * *files*, so a tree can be fully migrated and still have a broken fresh
 * install: a migration adds a table, `schema.sql` never learns about it, and
 * every existing database is fine while every new one is wrong. That is the
 * drift this catches, and it is invisible until the first deploy.
 *
 * ```ts
 * import { assertSchemaMatches, schemaShape } from '@creadev.org/db/migrate/sqlite';
 *
 * const fresh = await schemaShape(await openDb());      // schema.sql applied
 * const built = await schemaShape(await migratedDb());  // every migration applied
 * assertSchemaMatches(fresh, built);
 * ```
 *
 * It is a separate entry point because `sqlite_master` is SQLite's. The runner
 * stays driver-agnostic, and a Postgres tree gets its own helper rather than a
 * lowest-common-denominator one.
 *
 * This compares shapes; it does not own them. No DDL is generated, no table is
 * created, and nothing here decides what the schema should be.
 */

import type { MigrationExecutor } from './migrate.js';
import { DEFAULT_MIGRATIONS_TABLE } from './migrate.js';

export interface SchemaObject {
  readonly type: 'table' | 'index';
  readonly name: string;
  /** The DDL as SQLite recorded it, normalised so two spellings of one shape match. */
  readonly sql: string;
  /** The DDL as SQLite recorded it, for a message a reader can act on. */
  readonly ddl: string;
  /** The table an index belongs to. Absent for a table. */
  readonly table?: string;
}

export interface SchemaDifference {
  /** `missing from schema` = the migrations build it and `schema.sql` does not. */
  readonly kind: 'missing from schema' | 'only in schema' | 'different DDL';
  readonly type: 'table' | 'index';
  readonly name: string;
  readonly expected?: string;
  readonly actual?: string;
}

export class SchemaDriftError extends Error {
  readonly code = 'SCHEMA_DRIFT';
  constructor(readonly differences: readonly SchemaDifference[]) {
    super(`schema: ${differences.length} difference(s)\n${differences.map(describe).join('\n')}`);
    this.name = 'SchemaDriftError';
  }
}

export interface SchemaShapeOptions {
  /** Tables to ignore. Defaults to the migration ledger. */
  exclude?: readonly string[];
}

interface MasterRow {
  type: string;
  name: string;
  tbl_name: string;
  sql: string | null;
}

/**
 * One spelling per shape. Case, quoting, whitespace and `IF NOT EXISTS` are
 * cosmetic in SQLite; a difference in any of them is not drift, and reporting
 * it would train a reader to ignore the check.
 */
export function normaliseDdl(sql: string): string {
  return sql
    .replace(/--[^\n]*/g, ' ')
    .replace(/\bif\s+not\s+exists\b/gi, ' ')
    .replace(/["'`[\]]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s*([(),])\s*/g, '$1')
    .replace(/;\s*$/, '')
    .trim()
    .toLowerCase();
}

function isInternal(row: MasterRow, exclude: readonly string[]): boolean {
  // `sqlite_%` covers the internal tables and `sqlite_autoindex_%`, whose `sql`
  // is NULL because no statement created them.
  if (row.name.startsWith('sqlite_')) return true;
  if (row.sql === null) return true;
  return exclude.includes(row.name);
}

/** Read the shape of a database, sorted so two shapes compare in a stable order. */
export async function schemaShape(
  db: MigrationExecutor,
  options: SchemaShapeOptions = {},
): Promise<SchemaObject[]> {
  const exclude = options.exclude ?? [DEFAULT_MIGRATIONS_TABLE];
  const { rows } = await db.query<MasterRow>(
    "SELECT type, name, tbl_name, sql FROM sqlite_master WHERE type IN ('table', 'index') ORDER BY type, name",
  );

  return rows
    .filter((row) => !isInternal(row, exclude))
    .map((row): SchemaObject => {
      const type = row.type === 'index' ? 'index' : 'table';
      return {
        type,
        name: row.name,
        sql: normaliseDdl(row.sql ?? ''),
        ddl: (row.sql ?? '').trim(),
        ...(type === 'index' ? { table: row.tbl_name } : {}),
      };
    })
    .sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type.localeCompare(b.type)));
}

function describe(difference: SchemaDifference): string {
  const label = `${difference.type} ${difference.name}`;
  if (difference.kind === 'different DDL') {
    return `  ${difference.kind}: ${label}\n    schema.sql: ${difference.expected}\n    migrations: ${difference.actual}`;
  }
  if (difference.kind === 'missing from schema') {
    return `  ${difference.kind}: ${label}\n    migrations build: ${difference.actual}`;
  }
  return `  ${difference.kind}: ${label}\n    schema.sql has: ${difference.expected}`;
}

/**
 * Compare a fresh install against a migrated one.
 *
 * `fresh` is what `schema.sql` builds; `built` is what the migration history
 * builds. A row that the migrations build and `schema.sql` does not is
 * `missing from schema`, which is the drift that breaks a new database while
 * every old one keeps working.
 */
export function diffSchema(fresh: readonly SchemaObject[], built: readonly SchemaObject[]): SchemaDifference[] {
  const key = (object: SchemaObject): string => `${object.type}:${object.name}`;
  const freshByKey = new Map(fresh.map((object) => [key(object), object]));
  const builtByKey = new Map(built.map((object) => [key(object), object]));
  const differences: SchemaDifference[] = [];

  for (const [id, object] of builtByKey) {
    const counterpart = freshByKey.get(id);
    if (!counterpart) {
      differences.push({ kind: 'missing from schema', type: object.type, name: object.name, actual: object.ddl });
    } else if (counterpart.sql !== object.sql) {
      differences.push({
        kind: 'different DDL',
        type: object.type,
        name: object.name,
        expected: counterpart.ddl,
        actual: object.ddl,
      });
    }
  }

  for (const [id, object] of freshByKey) {
    if (!builtByKey.has(id)) {
      differences.push({ kind: 'only in schema', type: object.type, name: object.name, expected: object.ddl });
    }
  }

  return differences;
}

/** Throw `SchemaDriftError` naming every row that differs. Silent when they match. */
export function assertSchemaMatches(fresh: readonly SchemaObject[], built: readonly SchemaObject[]): void {
  const differences = diffSchema(fresh, built);
  if (differences.length > 0) throw new SchemaDriftError(differences);
}
