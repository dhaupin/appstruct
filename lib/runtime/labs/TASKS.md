# TASKS — runtime

Last updated: 2026-12-20 · lane `RUNTIME`
Keys are minted with `python scripts/task_ids.py next --lane RUNTIME` and
validated with `python scripts/task_ids.py check` from the repo root. Do not
choose your own ID.

Repo-wide work lives in [labs/TASKS.md](../../labs/TASKS.md); this file holds
only what belongs to this package.

## Session 2026-12-20

0.3.1 with 4 test(s). The suite builds, packs clean and
passes. The gaps below are what the current tests do not prove.

| ID | Task | Status | Notes |
| --- | --- | --- | --- |
| T035-RUNTIME-70MJ2 | decide what `think` is for | todo | It returns a value shaped like a decision but calls nothing. Either it becomes a seam with a documented contract or it goes. |
| T036-RUNTIME-MDMQ2 | test the state transitions | todo | Four assertions; the init-then-act path is covered, the failure paths are not. |
