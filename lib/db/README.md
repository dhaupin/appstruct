# @creadev.org/db

> Connections, pooling and transactions for SQL databases, with the driver injected.

[Creadev](https://creadev.org) · [appstruct](https://appstruct.creadev.org) · [docs](https://docs.creadev.org/appstruct/db/) · [npm](https://www.npmjs.com/package/@creadev.org/db) · [appstruct npm](https://www.npmjs.com/package/appstruct) · [source](https://github.com/dhaupin/appstruct/tree/main/lib/db)

[![npm](https://img.shields.io/npm/v/@creadev.org/db)](https://www.npmjs.com/package/@creadev.org/db)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Creadev](https://img.shields.io/badge/Creadev-creadev.org-6f42c1)](https://creadev.org)

A driver is injected, never bundled: this package owns mechanism, and it does
not know what a table means.

```bash
npm install @creadev.org/db
```

## Usage

```typescript
import { createPool, type Driver } from '@creadev.org/db';

const driver: Driver = { connect: async () => pgConnect(connectionString) };
const pool = createPool({ driver, max: 10, acquireTimeoutMs: 5000 });

const { rows } = await pool.query<{ id: string }>('select id from users where tenant = $1', [tenant]);

const id = await pool.transaction(async (tx) => {
  const { rows } = await tx.query<{ id: string }>('insert into users (name) values ($1) returning id', [name]);
  await tx.query('insert into audit (actor) values ($1)', [name]);
  return rows[0].id;
});
```

Nothing here imports `pg`, `better-sqlite3` or anything else. The host writes the
adapter, which is what lets one pool serve Postgres today and something else
later without a dependency moving.

## API

| Export | Description |
|---|---|
| `createPool(options)` | Build a pool over a `Driver` |
| `pool.query(sql, params)` | Borrow, run, give back |
| `pool.withConnection(fn)` | Hold a connection across several statements |
| `pool.transaction(fn)` | `BEGIN`, callback, `COMMIT`; `ROLLBACK` and rethrow on failure |
| `pool.stats()` | `{ size, idle, borrowed, waiting, opened }` |
| `pool.drain()` | Refuse new work, close idle, wait for borrowed |
| `PoolTimeoutError` | Thrown when no connection frees up in time; `code: 'POOL_TIMEOUT'` |

## The port

```typescript
interface Connection {
  query<Row>(sql: string, params?: readonly unknown[]): Promise<{ rows: Row[]; rowCount: number }>;
  close(): Promise<void>;
}
interface Driver {
  connect(): Promise<Connection>;
}
```

SQL text and parameters, because that is the one shape every driver already
has. A store that is not SQL does not belong behind this port.

## Failure rules

These are the whole point of the package, so they are stated rather than implied:

- **A connection that threw is closed, not pooled.** It may be mid-protocol;
  closing it costs a dial, reusing it costs whatever half-read state it holds.
- **A transaction whose `ROLLBACK` failed is closed.** Its state is unknown, and
  an unknown state must not be handed to the next caller.
- **A transaction whose `BEGIN` failed is closed**, for the same reason.
- **Timeouts free the caller, not the server.** Acquire timeout rejects with
  `PoolTimeoutError`; there is no cancellation protocol underneath, so the
  database may still be working on the query.
- **Transactions do not nest.** A nested `pool.transaction` borrows a second
  connection and can deadlock the pool at `max: 1`. Nesting needs savepoints,
  which are not implemented.

## Migrations

`@creadev.org/db/migrate` applies an app-owned set of SQL files and records what
has run. It generates no DDL and knows no table name.

```ts
import { migrate } from '@creadev.org/db/migrate';
import { filesFromDirectory } from '@creadev.org/db/migrate/node';

const files = filesFromDirectory('./migrations');
await migrate({ db: connection, files, mode: 'apply' });
```

| Option | Default | Meaning |
| --- | --- | --- |
| `db` | required | anything with `query(sql, params)`; add `exec(sql)` for multi-statement files |
| `files` | required | `{ name, sql }`, where `name` is `NNNN_name.sql` |
| `table` | `_migrations` | the ledger, validated as a table name |
| `mode` | `apply` | `apply`, `plan` (report) or `check` (report and throw) |
| `now` | `Date.now` | timestamp recorded on each row |

A file that changed after it was applied throws `MIGRATION_CHANGED` and names
itself. A pending file in `check` mode throws `MIGRATION_PENDING`. Each migration
and its ledger row are two statements, so a failure leaves the database at the
last good step. [Full contract](./docs/migrate.md).

## D1 and other edge databases

Not supported, deliberately. D1 has no interactive transactions and no
connection to pool, so a `Driver` for it would be a pool that pools nothing.
Edge SQL belongs on the binding itself, or behind a port with its own conformance
suite; see `@creadev.org/payments/store-d1`. The line is the transaction: two
statements that must roll back together means a pooled server, which is this
package's job.

## License

MIT
