/**
 * `@creadev.org/db/migrate/node`
 *
 * The one part of the runner that touches a filesystem. It is a separate entry
 * point so the core stays importable from a runtime that has no `node:fs`, and
 * so a bundler never sees the import in a Worker build.
 */

import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import type { MigrationFile } from './migrate.js';

/**
 * Read `*.sql` from a directory, in file-name order. Non-`.sql` files are
 * ignored; a `.sql` file with an undefined name is left for `migrate` to refuse,
 * so the error names the file rather than the directory.
 */
export function filesFromDirectory(dir: string): MigrationFile[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((entry) => entry.endsWith('.sql'))
    .sort()
    .map((entry) => ({ name: entry, sql: readFileSync(join(dir, entry), 'utf8') }));
}
