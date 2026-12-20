# TASKS — framework

Last updated: 2026-12-20 · lane `FRAMEWORK`
Keys are minted with `python scripts/task_ids.py next --lane FRAMEWORK` and
validated with `python scripts/task_ids.py check` from the repo root. Do not
choose your own ID.

Repo-wide work lives in [labs/TASKS.md](../../labs/TASKS.md); this file holds
only what belongs to this package.

## Session 2026-12-20

0.3.1 with 3 test(s). The suite builds, packs clean and
passes. The gaps below are what the current tests do not prove.

| ID | Task | Status | Notes |
| --- | --- | --- | --- |
| T028-FRAMEWORK-TP4CY | decide whether this package survives | todo | A schema does what this does, with config. See T008-CORE in the root table. |
| T029-FRAMEWORK-4D9DK | document the collision set | todo | `get`, `getStatus`, `withRetry`, `withTimeout`, `CircuitBreaker` — the reason namespacing exists. |
