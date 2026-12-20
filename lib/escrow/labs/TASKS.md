# TASKS — escrow

Last updated: 2026-12-20 · lane `ESCROW`
Keys are minted with `python scripts/task_ids.py next --lane ESCROW` and
validated with `python scripts/task_ids.py check` from the repo root. Do not
choose your own ID.

Repo-wide work lives in [labs/TASKS.md](../../labs/TASKS.md); this file holds
only what belongs to this package.

## Session 2026-12-20

0.3.2 with 3 test(s). The suite builds, packs clean and
passes. The gaps below are what the current tests do not prove.

| ID | Task | Status | Notes |
| --- | --- | --- | --- |
| T025-ESCROW-3JW88 | test the budget, hold and quota paths | todo | Three assertions; `execute` is the interesting one and is barely covered. |
| T026-ESCROW-JPZ2H | decide what `execute` does when the operation fails | todo | It trips the circuit through a floating promise; whether that is enough is untested. |
