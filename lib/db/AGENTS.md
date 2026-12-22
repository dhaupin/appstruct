# AGENTS.md — @creadev.org/db

> Canonical guide for agents working in this package. Part of
> [appstruct](https://appstruct.creadev.org); the root [AGENTS.md](../../AGENTS.md) still applies.

## TL;DR

1. This is a standalone npm package. It must work with appstruct absent, and it
   must never import appstruct. The dependency arrow points up, never down.
2. Build and test from the repo root: `npm run build:lib` builds every declared
   package in dependency order, `npx vitest run lib/db` runs this one.
3. Sibling dependencies here: none. No driver is ever a dependency — it is
   injected. If this package ever imports `pg`, the design has failed.
4. Public surface is `src/index.ts` only.
5. Every new behaviour gets a test that can fail.
6. The migration runner applies files the app owns. It must never learn a table
   name, generate DDL, or run on import. A changed applied migration is a named
   refusal, never a skip, because the alternative is two databases that disagree
   with nothing saying so.
7. D1 is out of scope on purpose. No edge driver, no fake pool: an edge database
   has no interactive transaction and no connection to hold, so the port here
   would describe nothing. D1 consumers use the binding directly or a port with a
   conformance suite (`@creadev.org/payments/store-d1` is the reference).

## Layout

```
src/index.ts       the port, the pool, transactions
src/migrate.ts     the migration runner: names, checksums, ledger, modes
src/migrate-node.ts filesFromDirectory, the one filesystem entry point
src/index.test.ts  a probe driver that implements the port and records the calls
labs/              component notes
```

## Conventions

- The pool never learns what a query means. No table names, no model types.
- A connection that threw is closed, not reused. Saying "probably fine" about a
  socket that just failed is how a pool hands a half-read protocol to the next
  request.
- `stats()` is for operators: size, idle, borrowed, waiting, opened.
- Timeouts reject the caller; they do not cancel the server.

## Tasks

Rows are in the `DB` lane, [`labs/tasks/DB.md`](../../labs/tasks/DB.md). Add one
with `npm run tasks -- add --lane DB --title "..."` rather than by
hand: a hand-written row is how the `QOS` lane got two `T001`s. What shipped
belongs in `labs/tasks/log/<date>.md`.

## Open

- A Postgres adapter belongs here eventually, but it needs a live database to
  test, so it is not written yet. When it lands it must be tested against a real
  server, not a fake one.
- Savepoints would let transactions nest. Not implemented, and the README says so.
