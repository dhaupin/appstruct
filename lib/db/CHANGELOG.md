# Changelog

## [Unreleased]

## [0.4.0] - 2026-12-22

New entry point `@creadev.org/db/d1`: the structural shape of a Cloudflare D1
binding, and nothing else.

- `D1Database`, `D1PreparedStatement` and `D1Result`, types only. No driver, no
  pool: the pool still refuses D1, because a `Driver` over something with no
  connection to hold is a pool that pools nothing. A type is not a pool.
- It exists because two packages had each declared this shape -
  `payments/store-d1` and `security/rate-limit-d1` - and they had drifted:
  `success` was optional in one and required in the other, `run()` was generic in
  one only. Both now import it and re-export it, so their own subpaths keep their
  surface.
- The port asks for `prepare()` only. A real binding has `batch`, `exec`, `dump`
  and `withSession` and still satisfies it; a test double needs one method.

Tests: 4 type-level assertions in `d1.test.ts` - a narrow double and a full
binding both satisfy the port, the result reads either way, and a binding without
`prepare()` is refused at compile time.


## [0.3.0] - 2026-12-22

`@creadev.org/db/migrate/sqlite`: the fresh-install gate that `mode: 'check'`
cannot be. `check` reports pending files, so a fully migrated tree can still
have a `schema.sql` that builds a different database.

- `schemaShape(db)` reads `sqlite_master` for tables and indexes, skips
  `sqlite_%` and the ledger, and normalises case, quoting, whitespace and
  `IF NOT EXISTS` so two spellings of one shape match.
- `diffSchema(fresh, built)` reports every row: `missing from schema` (the
  migrations build it, `schema.sql` does not - the fresh-install bug), `only in
  schema`, and `different DDL`, each with both DDL strings.
- `assertSchemaMatches(fresh, built)` throws `SchemaDriftError` naming each row.
- The runner is unchanged and still imports no driver: this is a separate entry
  point because `sqlite_master` is SQLite's.
- Tests run on real SQLite: a migration that adds a table without `schema.sql`
  fails with the table named, a changed column or index fails with the object
  named, and a matching pair passes.

## [0.2.0] - 2026-12-22

Migrations ship as an entry point, because applying an app-owned set of SQL files
is mechanism and the schema is still the app's.

- `@creadev.org/db/migrate`: `migrate({ db, files, table, mode })` applies
  `NNNN_name.sql` files in lexical order and records `(name, checksum,
  applied_at)` in a ledger. `mode` is `apply`, `plan` or `check`; `check` throws
  `MIGRATION_PENDING` so a CI gate fails instead of passing quietly.
- A migration whose contents changed after it was applied throws
  `MIGRATION_CHANGED` and names itself. It is refused before any pending file
  runs, so a changed history stops the run rather than half-applying a newer
  file. `MIGRATION_FAILED` names the file that broke and leaves the ledger at the
  last good step.
- The checksum is FNV-1a, the algorithm the ledger it replaces already used, so
  an existing database does not read every applied migration as changed.
- A file name that is not `NNNN_name.sql` and a ledger table name that is not a
  table name are both refused before a statement runs. The table name is
  interpolated, never parameterised.
- `@creadev.org/db/migrate/node`: `filesFromDirectory(dir)`, the only part that
  touches a filesystem, kept in its own entry point so a Worker build never sees
  `node:fs`.

Verified against the reference it replaces: Gistory's 14 migrations apply to a
fresh database through this runner, a second run applies nothing, and the
resulting shape matches its `schema.sql` object for object.

Additive. No existing export changed meaning.

## [0.1.3] - 2026-12-22

Documentation only: the D1 question is answered rather than left implied.

- D1 is out of scope, and the reason is the transaction: no interactive
  `BEGIN`/`COMMIT`, no socket to pool, so a `Driver` for it would be a pool that
  pools nothing. An edge consumer writes the binding directly, or puts a port
  with a conformance suite in front of it.
- `@creadev.org/payments/store-d1` is the worked example: it types the binding
  structurally and loses the uniqueness and version races in SQLite rather than
  in a read-then-write between isolates.

## [0.1.2] - 2026-12-21

The package ships its own docs page, in the tarball and on the site.

- `docs/index.md` states the failure rules that a pool hides, which the
  README's API table cannot carry.

## [0.1.1] - 2026-12-21

Released from the appstruct monorepo, which is now this package's home.
The API is unchanged.

## [0.1.0] - 2026-12-21

First cut: mechanism only.

- `Driver` and `Connection` ports. SQL text plus parameters, because that is the
  shape every driver already has. No driver is bundled or imported.
- `createPool`: a ceiling on physical connections, a queue for the rest, an
  acquire timeout that rejects with `PoolTimeoutError`, idle expiry, and
  `drain()` that refuses new work and waits for borrowed connections.
- `pool.transaction`: `BEGIN`, callback, `COMMIT`, with `ROLLBACK` and rethrow on
  failure. A transaction whose `BEGIN` or `ROLLBACK` failed closes its
  connection rather than returning it to the pool.
- `pool:withConnection` / `pool.withConnection`: a connection that threw is
  closed, not reused.
- `stats()` for operators: size, idle, borrowed, waiting, opened.
