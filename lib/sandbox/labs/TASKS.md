# TASKS — sandbox

Last updated: 2026-12-20 · lane `SANDBOX`
Keys are minted with `python scripts/task_ids.py next --lane SANDBOX` and
validated with `python scripts/task_ids.py check` from the repo root. Do not
choose your own ID.

Repo-wide work lives in [labs/TASKS.md](../../labs/TASKS.md); this file holds
only what belongs to this package.

## Session 2026-12-20

0.3.1 with 7 test(s). The suite builds, packs clean and
passes. The gaps below are what the current tests do not prove.

| ID | Task | Status | Notes |
| --- | --- | --- | --- |
| T037-SANDBOX-7CS4X | enforce or remove `requireLock` | todo | It is stored and never read. A documented option that does nothing is worse than no option. |
| T038-SANDBOX-YSFGA | decide whether a failed operation spends quota | todo | It does today, because the counter increments before the call. |
