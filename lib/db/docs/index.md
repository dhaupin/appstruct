---
permalink: /
layout: default
title: creadev-db docs
description: A connection pool and a transaction helper for SQL, with the driver injected and the failure rules stated rather than implied.
nav_order: 1
---

# creadev-db docs

`@creadev.org/db` is a connection pool and a transaction helper. It owns
mechanism and knows nothing about what a table means: the driver is injected,
never bundled, so one pool serves Postgres today and something else later
without a dependency moving.

```bash
npm install @creadev.org/db
```

The [README](https://github.com/dhaupin/appstruct/tree/main/lib/db#readme)
carries install, a worked example and the full API table. This page carries the
part worth reading before you trust it with a transaction: the port it accepts
and what happens when a connection fails.

## The port

Two interfaces, and SQL text with parameters as the only shape - because that is
the one shape every driver already has. A store that is not SQL does not belong
behind this port.

| Type | What it says |
| --- | --- |
| `Connection` | `query<Row>(sql, params?)` returning `{ rows, rowCount }`, and `close()` |
| `Driver` | `connect(): Promise<Connection>` - the host writes this |
| `PoolOptions` | `{ driver, max, acquireTimeoutMs }` |
| `Pool` | `query`, `withConnection`, `transaction`, `stats`, `drain` |
| `PoolStats` | `{ size, idle, borrowed, waiting, opened }` |

`drain()` refuses new work, closes what is idle, and waits for what is borrowed.
It is the only orderly way down; a pool closed under a caller hands that caller a
connection the server has already dropped.

## Failure rules

The rules are the package. A pool that leaks a broken connection is worse than no
pool at all, so each of these is a decision, not a fallback:

| Situation | What happens | Why |
| --- | --- | --- |
| A connection threw | closed, not returned to the pool | it may be mid-protocol; closing costs a dial, reuse costs whatever half-read state it holds |
| `ROLLBACK` failed | the connection is closed | its state is unknown, and unknown state must not reach the next caller |
| `BEGIN` failed | the connection is closed | the same reason |
| No connection within `acquireTimeoutMs` | `PoolTimeoutError`, `code: 'POOL_TIMEOUT'` | the caller is freed, the server is not - there is no cancellation protocol underneath, so the query may still be running |
| `pool.transaction` nested inside a transaction | borrows a second connection | at `max: 1` it deadlocks the pool; nesting needs savepoints, and there are none |

## What it is not

No query builder, no migrations, no schema, no retry. Those are decisions about a
database, and this package deliberately makes none of them: it holds the
connections and it keeps the transaction boundary honest.

The [payments](/payments/) package sits on a store port like this one
without importing it, which is the point of keeping the driver out.
