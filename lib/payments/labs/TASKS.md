# TASKS — payments

Last updated: 2026-12-21

Repo-wide work lives in [labs/TASKS.md](../../labs/TASKS.md); this file holds
only what belongs to this package. Keys are minted from the repo root with
`python scripts/task_ids.py next --lane PAY`.

## Session 2026-12-21

0.1.0: the model. Money, the state machine, the store port with its conformance
suite, the provider port, the facade, and the DDL as data. 34 tests, nine of
which are the conformance cases run against the memory store.

What is not here, and why:

| Gap | Why |
| --- | --- |
| a provider adapter | needs a real sandbox to test; a fake would prove the fake |
| `@creadev.org/payments/store` (db-backed) | the next package; the only place allowed to depend on `db` |
| webhooks | a delivery protocol with retries is its own design, and `qos` already has the retry |
| subscriptions | order/subscription semantics are still being decided |
| transactionality of update+append | the port has no transaction; the row is the record, the event is derived |
