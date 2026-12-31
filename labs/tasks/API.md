# API

One row per task. Column order is fixed and checked. `status` is one of
`todo`, `in progress`, `blocked`, `cancelled`, `done`; `links` is space-separated
refs. What shipped belongs in `log/<date>.md`, not in a row.
`created` is when the row arrived and may be empty for work older than the column;
`blocked_by` holds keys only - a sibling store's key is `vant:T009-PAY-11111`, and an issue number belongs in `links`.

| id | title | status | owner | created | updated | links | blocked_by |
| --- | --- | --- | --- | --- | --- | --- | --- |
| T015-API-934K4 | cover the error paths | in progress | runner-1 | - | 2026-12-30 | - | - |
| T016-API-CKEQD | decide whether it should call `network` instead of `fetch` | todo | - | - | - | - | - |
