# TASKS — config

Last updated: 2026-12-20 · lane `CONFIG`
Keys are minted with `python scripts/task_ids.py next --lane CONFIG` and
validated with `python scripts/task_ids.py check` from the repo root. Do not
choose your own ID.

Repo-wide work lives in [labs/TASKS.md](../../labs/TASKS.md); this file holds
only what belongs to this package.

## Session 2026-12-20

0.3.1 with 2 test(s). The suite builds, packs clean and
passes. The gaps below are what the current tests do not prove.

| ID | Task | Status | Notes |
| --- | --- | --- | --- |
| T021-CONFIG-VZ5KW | test precedence and coercion | todo | Two assertions. Defaults versus env, numbers versus strings. |
| T022-CONFIG-Q2WT0 | document the precedence order | todo | It is implied by the code and stated nowhere. |
