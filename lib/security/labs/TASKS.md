# TASKS — security

Last updated: 2026-12-20 · lane `SECURITY`
Keys are minted with `python scripts/task_ids.py next --lane SECURITY` and
validated with `python scripts/task_ids.py check` from the repo root. Do not
choose your own ID.

Repo-wide work lives in [labs/TASKS.md](../../labs/TASKS.md); this file holds
only what belongs to this package.

## Session 2026-12-20

0.3.4 with 69 test(s). The suite builds, packs clean and
passes. The gaps below are what the current tests do not prove.

| ID | Task | Status | Notes |
| --- | --- | --- | --- |
| T039-SECURITY-8PH4E | keep a hostile-input test per sanitizer | todo | Every new sanitizer ships with a bypass attempt, not a happy path. |
