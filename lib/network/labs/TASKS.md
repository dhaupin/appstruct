# TASKS — network

Last updated: 2026-12-20 · lane `NETWORK`
Keys are minted with `python scripts/task_ids.py next --lane NETWORK` and
validated with `python scripts/task_ids.py check` from the repo root. Do not
choose your own ID.

Repo-wide work lives in [labs/TASKS.md](../../labs/TASKS.md); this file holds
only what belongs to this package.

## Session 2026-12-20

0.3.1 with 2 test(s). The suite builds, packs clean and
passes. The gaps below are what the current tests do not prove.

| ID | Task | Status | Notes |
| --- | --- | --- | --- |
| T032-NETWORK-PJZT8 | test the allowlist | todo | Two assertions over thirty-five exports. The allowlist is a security boundary and is untested. |
| T033-NETWORK-QZA3S | decide whether an empty allowlist should allow or refuse | todo | It allows every host today. Fail-open is a choice; it should be a stated one. |
