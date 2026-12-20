# TASKS — server

Last updated: 2026-12-20 · lane `SERVER`
Keys are minted with `python scripts/task_ids.py next --lane SERVER` and
validated with `python scripts/task_ids.py check` from the repo root. Do not
choose your own ID.

Repo-wide work lives in [labs/TASKS.md](../../labs/TASKS.md); this file holds
only what belongs to this package.

## Session 2026-12-20

0.3.1 with 2 test(s). The suite builds, packs clean and
passes. The gaps below are what the current tests do not prove.

| ID | Task | Status | Notes |
| --- | --- | --- | --- |
| T040-SERVER-1VTQN | give `listen()` a transport or rename the package | todo | `createServer` returns a route table; nothing serves. Either Node's `http` behind the same surface, or the docs stop saying server. |
| T041-SERVER-2A2QJ | test router matching | todo | Two assertions; path parameters and method matching are the contract. |
