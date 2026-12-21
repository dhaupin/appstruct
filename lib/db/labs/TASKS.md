# TASKS — db

Last updated: 2026-12-21

Repo-wide work lives in [labs/TASKS.md](../../labs/TASKS.md); this file holds
only what belongs to this package. Keys are minted from the repo root with
`python scripts/task_ids.py next --lane DB`.

## Session 2026-12-21

0.1.0: the port, the pool and transactions, with 12 tests against a probe driver
that implements the port. What the tests do not prove, and cannot without a
server:

| Gap | Why it is not done |
| --- | --- |
| a Postgres adapter | needs a live database to test; a fake would only prove the fake works |
| nested transactions / savepoints | design, not code: needs a savepoint API on the port |
| cancellation | no portable cancel on the wire; the acquire timeout frees the caller only |
