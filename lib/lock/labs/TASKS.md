# TASKS — lock

Last updated: 2026-12-20 · lane `LOCK`
Keys are minted with `python scripts/task_ids.py next --lane LOCK` and
validated with `python scripts/task_ids.py check` from the repo root. Do not
choose your own ID.

Repo-wide work lives in [labs/TASKS.md](../../labs/TASKS.md); this file holds
only what belongs to this package.

## Session 2026-12-20

0.3.1 with 1 test(s). The suite builds, packs clean and
passes. The gaps below are what the current tests do not prove.

| ID | Task | Status | Notes |
| --- | --- | --- | --- |
| T030-LOCK-5FW4H | test expiry, rate limit and token mismatch | todo | One assertion today. These three are the whole safety story. |
| T031-LOCK-RG8JX | document that it is not distributed | todo | The name invites the wrong assumption. |
