# TASKS — cache

Last updated: 2026-12-20 · lane `CACHE`
Keys are minted with `python scripts/task_ids.py next --lane CACHE` and
validated with `python scripts/task_ids.py check` from the repo root. Do not
choose your own ID.

Repo-wide work lives in [labs/TASKS.md](../../labs/TASKS.md); this file holds
only what belongs to this package.

## Session 2026-12-20

0.3.1 with 1 test(s). The suite builds, packs clean and
passes. The gaps below are what the current tests do not prove.

| ID | Task | Status | Notes |
| --- | --- | --- | --- |
| T019-CACHE-64AGV | test TTL expiry, eviction order and stats | todo | One assertion today. `LRU` extends `Cache`; nothing proves it evicts by access rather than insertion. |
| T020-CACHE-ZFXCT | decide what `LRU` adds over `Cache` | todo | If it is only the name, say so; if it changes eviction, test it. |
