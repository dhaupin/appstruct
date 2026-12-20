# TASKS — qos

Last updated: 2026-12-20 · lane `QOS`
Keys are minted with `python scripts/task_ids.py next --lane QOS` and
validated with `python scripts/task_ids.py check` from the repo root. Do not
choose your own ID.

Repo-wide work lives in [labs/TASKS.md](../../labs/TASKS.md); this file holds
only what belongs to this package.

## Session 2026-12-20

0.3.4 with 32 test(s). The suite builds, packs clean and
passes. The gaps below are what the current tests do not prove.

| ID | Task | Status | Notes |
| --- | --- | --- | --- |
| T034-QOS-YZERW | document bulkhead and throttler semantics | todo | The tests are good; the docs do not say what the limits count. |
