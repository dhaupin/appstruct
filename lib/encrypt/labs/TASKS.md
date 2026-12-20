# TASKS — encrypt

Last updated: 2026-12-20 · lane `ENCRYPT`
Keys are minted with `python scripts/task_ids.py next --lane ENCRYPT` and
validated with `python scripts/task_ids.py check` from the repo root. Do not
choose your own ID.

Repo-wide work lives in [labs/TASKS.md](../../labs/TASKS.md); this file holds
only what belongs to this package.

## Session 2026-12-20

0.3.1 with 2 test(s). The suite builds, packs clean and
passes. The gaps below are what the current tests do not prove.

| ID | Task | Status | Notes |
| --- | --- | --- | --- |
| T023-ENCRYPT-TK9BA | test round-trip and hash vectors | todo | Two assertions over ten exports. |
| T024-ENCRYPT-HXTCN | state which primitives back it | todo | WebCrypto and `node:crypto` differ; the README should say which is used and what happens where it is missing. |
