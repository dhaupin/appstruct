# TASKS — event

Last updated: 2026-12-20 · lane `EVENT`
Keys are minted with `python scripts/task_ids.py next --lane EVENT` and
validated with `python scripts/task_ids.py check` from the repo root. Do not
choose your own ID.

Repo-wide work lives in [labs/TASKS.md](../../labs/TASKS.md); this file holds
only what belongs to this package.

## Session 2026-12-20

0.3.1 with 2 test(s). The suite builds, packs clean and
passes. The gaps below are what the current tests do not prove.

| ID | Task | Status | Notes |
| --- | --- | --- | --- |
| T027-EVENT-RS2TQ | test queue ordering and fan-out | todo | Two assertions; ordering and multiple subscribers are the contract. |
