# TASKS — storage

Last updated: 2026-12-20 · lane `STORAGE`
Keys are minted with `python scripts/task_ids.py next --lane STORAGE` and
validated with `python scripts/task_ids.py check` from the repo root. Do not
choose your own ID.

Repo-wide work lives in [labs/TASKS.md](../../labs/TASKS.md); this file holds
only what belongs to this package.

## Session 2026-12-20

0.3.1 with 1 test(s). The suite builds, packs clean and
passes. The gaps below are what the current tests do not prove.

| ID | Task | Status | Notes |
| --- | --- | --- | --- |
| T042-STORAGE-DBK8Q | test get/set/list and scoping | todo | One assertion. Island scoping is the only interesting part and is untested. |
