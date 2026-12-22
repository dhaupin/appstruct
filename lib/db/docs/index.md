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

## D1 is out of scope, and that is a decision

Cloudflare D1 is not a pooled SQL server. There is no interactive
`BEGIN`/`COMMIT`, no socket to hold, and no long-lived connection for `max`,
`idleTimeoutMs` or `PoolTimeoutError` to describe. A `Driver` for it would be a
pool that pools nothing, and an interface that lies about the thing behind it is
worse than an absent one.

So this package is for pooled SQL servers, and an edge database is a different
shape of problem with a different answer:

- **Read and write the binding directly** when the query is the point.
- **Use a port with a conformance suite** when the invariants are the point.
  [`@creadev.org/payments/store-d1`](/payments/) does exactly that: it types the
  binding structurally, so it compiles without Workers types, and it loses the
  uniqueness and version races in SQLite rather than in a read-then-write between
  isolates.

The line is the transaction. If you need `BEGIN` and a rollback that covers two
statements, you are on a pooled server and this package is yours. If you need a
single statement to be atomic, which is what D1 gives you, then a port over the
binding is the honest shape, and adding `db` in between only adds a lie.

### The shape is shared, though

`@creadev.org/db/d1` exports `D1Database`, `D1PreparedStatement` and `D1Result`,
and it exports nothing else - no driver, no pool, no `BEGIN`. It is the binding's
*type*, in one place, because two ports had already declared it themselves:

- `@creadev.org/payments/store-d1` had `success?: boolean` and a non-generic
  `run()`;
- `@creadev.org/security/rate-limit-d1` had `success: boolean` and `run<T>()`.

Same binding, two answers, and the copies were drifting. The pool still refuses
D1 - that decision has not moved - but a type is not a pool, and a second copy of
a type is a second answer to a question that has one.

The port is narrow on purpose: only `prepare()` is required, because that is all
the two stores call. A real binding has `batch`, `exec`, `dump` and `withSession`
as well and satisfies it; a test double needs one method.

## What it is not

No query builder, no schema, no retry. Those are decisions about a database, and
this package deliberately makes none of them: it holds the connections and it
keeps the transaction boundary honest.

Applying an app-owned set of SQL files is mechanism rather than schema, so it
does ship, as a separate entry point: [Migrations](/db/migrate/) applies
`NNNN_name.sql` files in order, records a checksum, and refuses a file that
changed after it ran. It never runs on import, and it never decides what a table
means. The schema stays the app's.

The [payments](/payments/) package sits on a store port like this one
without importing it, which is the point of keeping the driver out.
