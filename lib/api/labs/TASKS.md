# TASKS — api

Last updated: 2026-12-20 · lane `API`
Keys are minted with `python scripts/task_ids.py next --lane API` and
validated with `python scripts/task_ids.py check` from the repo root. Do not
choose your own ID.

Repo-wide work lives in [labs/TASKS.md](../../labs/TASKS.md); this file holds
only what belongs to this package.

## Session 2026-12-20

0.3.1 with 6 test(s). The suite builds, packs clean and
passes. The gaps below are what the current tests do not prove.

| ID | Task | Status | Notes |
| --- | --- | --- | --- |
| T015-API-934K4 | cover the error paths | todo | Non-2xx, network failure, timeout. Six assertions over nine exports is thin. |
| T016-API-CKEQD | decide whether it should call `network` instead of `fetch` | todo | It bypasses the allowlist today, so `api` and `network` disagree about which hosts are reachable. |
