---
permalink: migrate/
layout: default
title: Migrations
description: Apply an app-owned, ordered set of SQL files and record a checksum, with plan and check modes for CI.
nav_order: 2
---

# Migrations

The runner applies an ordered set of SQL files that the app owns, and records
which ones a database has already run. It knows no table name, generates no DDL
and owns no schema. That is why it can exist in a package that refuses
migrations: applying files is mechanism, and the files are yours.

```bash
npm install @creadev.org/db
```

```ts
import { migrate } from '@creadev.org/db/migrate';
import { filesFromDirectory } from '@creadev.org/db/migrate/node';

const files = filesFromDirectory('./migrations');
await migrate({ db: connection, files, mode: 'apply' });
```

`db` is anything with `query(sql, params)`: a `Connection`, a `Pool`, or a D1
binding behind a shim. Supply `exec(sql)` too when the driver's `query` accepts a
single statement, because a migration file is a script.

## Names decide the order

A file is `NNNN_name.sql`, four digits and a name. Anything else is refused
before a single statement runs:

```text
0001_init.sql          ok
0002_add_tags.sql      ok
init.sql               refused: the order is not defined
0001_init.SQL          refused: the extension is part of the name
```

Two files with the same name are refused as well. Sorting by file name is only
an ordering if the names are an ordering, and a runner that guesses is a runner
that applies a migration before its dependency.

## The ledger

The runner keeps one table, `_migrations` by default:

| Column | Meaning |
| --- | --- |
| `name` | the file name, which is the primary key |
| `checksum` | FNV-1a of the file's contents |
| `applied_at` | `Date.now()` when it was recorded |

The checksum is FNV-1a rather than a cryptographic digest on purpose. It catches
an accidental edit to an applied file, which is the failure it exists to catch,
and it is the algorithm the ledger it replaces already used, so an existing
database does not read every applied migration as changed.

`table` changes the ledger's name and is validated against
`^[A-Za-z_][A-Za-z0-9_]*$`. A table name is interpolated into SQL, never
parameterised, so a name that is not a name is a refusal rather than a query.

## A changed migration is a refusal

If an applied file's contents change, the runner throws `MigrationError` with
code `MIGRATION_CHANGED` and the file's name. It does not skip the file, and it
does not re-apply it.

This is the one rule that matters most, because the alternative is silent
divergence: a database that ran the old version and a database built from the new
one disagree forever, and nothing in either one says so. The fix is a new
migration, not an edit.

The check runs before any pending file is applied, so a changed history stops the
whole run rather than half-applying a newer file.

## Modes

| Mode | Writes migrations | Writes the ledger | Throws on pending |
| --- | --- | --- | --- |
| `apply` (default) | yes | yes | no |
| `plan` | no | only the `CREATE TABLE IF NOT EXISTS` | no |
| `check` | no | only the `CREATE TABLE IF NOT EXISTS` | yes |

`plan` is the status report: what is applied, what is pending, what changed.
`check` is `plan` plus a refusal, which is the shape a CI gate wants: a database
that is behind fails the build instead of passing quietly.

`MIGRATION_PENDING` names every file that is not applied. `MIGRATION_FAILED`
names the file that broke and leaves the ledger at the last good step.

## What it does not do

No transactions around a migration. The port has no `BEGIN`, and a runner that
pretends to have one would be lying about the drivers it accepts. Each migration
runs, then its ledger row is written; a failure in between leaves the database at
the last good step, and the ledger says which step that was.

No schema comparison in the core. Diffing a fresh install against a migrated one
is SQLite-specific and lives in [schema parity](#schema-parity-sqlite), because
the runner has to stay driver-agnostic.

No down migrations. A migration that can be reversed is a migration whose
reversal nobody tested; write a forward one.

## Schema parity (SQLite)

`migrate({ mode: 'check' })` reports pending *files*. It cannot see the other
drift: a migration adds a table, `schema.sql` never learns about it, and every
existing database is fine while every fresh install is broken. That stays hidden
until the first new deploy.

`@creadev.org/db/migrate/sqlite` compares the two shapes:

```ts
import { assertSchemaMatches, schemaShape } from '@creadev.org/db/migrate/sqlite';

const fresh = await schemaShape(dbFromSchemaSql);
const built = await schemaShape(dbWithEveryMigrationApplied);

assertSchemaMatches(fresh, built); // throws SchemaDriftError, naming each row
```

It reads `sqlite_master` for tables and indexes, skips `sqlite_%` and the
migration ledger, and compares by `(type, name)`. Case, quoting, whitespace and
`IF NOT EXISTS` are cosmetic in SQLite and normalised away; anything else is a
difference. Three kinds are reported, by name and with both DDL strings:

- `missing from schema` - the migrations build it and `schema.sql` does not. This
  is the one that breaks a fresh install.
- `only in schema` - `schema.sql` has something no migration builds.
- `different DDL` - both have it, in a different shape.

`diffSchema(fresh, built)` returns the rows when you want to print them instead
of throw. It reports every difference, not the first, so one run shows the whole
gap.

This compares shapes; it does not own them. No DDL is generated, no table is
created, and nothing here decides what the schema should be.
