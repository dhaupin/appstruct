# TASKS — auth

Last updated: 2026-12-20 · lane `AUTH`
Keys are minted with `python scripts/task_ids.py next --lane AUTH` and
validated with `python scripts/task_ids.py check` from the repo root. Do not
choose your own ID.

Repo-wide work lives in [labs/TASKS.md](../../labs/TASKS.md); this file holds
only what belongs to this package.

## Session 2026-12-20

0.3.1 with 2 test(s). The suite builds, packs clean and
passes. The gaps below are what the current tests do not prove.

| ID | Task | Status | Notes |
| --- | --- | --- | --- |
| T017-AUTH-1ECDP | test expiry and token validation | todo | Two assertions today; the expiry path is untested. |
| T018-AUTH-W4WMZ | document the token format | todo | Nothing states whether a token is opaque or self-describing, which decides whether it can be verified without state. |
