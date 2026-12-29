# ENCRYPT

One row per task. Column order is fixed and checked. `status` is one of
`todo`, `in progress`, `blocked`, `cancelled`, `done`; `links` is space-separated
refs. What shipped belongs in `log/<date>.md`, not in a row.
`created` is when the row arrived and may be empty for work older than the column;
`blocked_by` holds keys only - an issue number belongs in `links`.

| id | title | status | owner | created | updated | links | blocked_by |
| --- | --- | --- | --- | --- | --- | --- | --- |
| T023-ENCRYPT-TK9BA | test round-trip and hash vectors | todo | - | - | - | - | - |
| T024-ENCRYPT-HXTCN | state which primitives back it | todo | - | - | - | - | - |
