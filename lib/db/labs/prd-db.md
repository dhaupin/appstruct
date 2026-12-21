# PRD — @creadev.org/db

Status: 0.1.0 · 2026-12-21 · lane `DB`
Parent: [prd-appstruct.md](../../labs/prd-appstruct.md) · Tasks: [TASKS.md](./TASKS.md)

## What it is for

One place that holds connections, so every product does not grow its own pool
with its own timeout bug. It owns mechanism: dialling, borrowing, returning,
transactions, draining. It does not own meaning — no table names, no models, and
no idea that a payment exists.

## The decision that shapes it

From prd-appstruct §11, decision 5: `payments` owns the model and its store port;
`db` owns the mechanism and never learns what a payment is. The arrow runs one
way. A `db` that knew about payments would become the place every product's
schema lives, which is the framework we retired.

## Shape

- `Driver` / `Connection` ports. A driver is injected; none is a dependency.
- `createPool`: ceiling, queue, acquire timeout, idle expiry, `drain()`.
- `transaction(fn)`: `BEGIN`, callback, `COMMIT`; `ROLLBACK` and rethrow.
- A connection that threw, or whose `BEGIN`/`ROLLBACK` failed, is closed rather
  than pooled. An unknown protocol state is not handed to the next caller.

## Not in scope

| Excluded | Why |
| --- | --- |
| migrations | the app owns its schema; a library that migrates is a framework |
| an ORM | the port is SQL text and parameters, which every driver already speaks |
| a bundled driver | `pg` as a dependency would drag a socket stack into every consumer |
| nested transactions | needs savepoints on the port; documented as unsupported for now |

## Open

- A Postgres adapter is the first real one, and it needs a live server to test.
  Writing it against a fake would prove the fake.
- Savepoints, if nesting turns out to be needed.
