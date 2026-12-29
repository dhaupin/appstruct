# LOG

One row per task. Column order is fixed and checked. `status` is one of
`todo`, `in progress`, `blocked`, `cancelled`, `done`; `links` is space-separated
refs. What shipped belongs in `log/<date>.md`, not in a row.
`created` is when the row arrived and may be empty for work older than the column;
`blocked_by` holds keys only - an issue number belongs in `links`.

| id | title | status | owner | created | updated | links | blocked_by |
| --- | --- | --- | --- | --- | --- | --- | --- |
| T075-LOG-7Q3KD | publish 0.1.0 | done | openhands | - | 2026-12-22 | #98 | - |
| T076-LOG-8RM2F | decide whether the console sink should pretty-print on a TTY | todo | - | - | - | - | - |
| T077-LOG-9TN4H | decide whether `child()` may override redaction per scope | todo | - | - | - | - | - |
