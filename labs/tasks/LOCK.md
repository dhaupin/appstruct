# LOCK

One row per task. Column order is fixed and checked. `status` is one of
`todo`, `in progress`, `blocked`, `cancelled`, `done`; `links` is space-separated
refs. What shipped belongs in `log/<date>.md`, not in a row.
`created` is when the row arrived and may be empty for work older than the column;
`blocked_by` holds keys only - an issue number belongs in `links`.

| id | title | status | owner | created | updated | links | blocked_by |
| --- | --- | --- | --- | --- | --- | --- | --- |
| T030-LOCK-5FW4H | test expiry, rate limit and token mismatch | todo | - | - | - | - | - |
| T031-LOCK-RG8JX | document that it is not distributed | todo | - | - | - | - | - |
