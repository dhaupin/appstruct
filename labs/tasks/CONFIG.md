# CONFIG

One row per task. Column order is fixed and checked. `status` is one of
`todo`, `in progress`, `blocked`, `cancelled`, `done`; `links` is space-separated
refs. What shipped belongs in `log/<date>.md`, not in a row.
`created` is when the row arrived and may be empty for work older than the column;
`blocked_by` holds keys only - an issue number belongs in `links`.

| id | title | status | owner | created | updated | links | blocked_by |
| --- | --- | --- | --- | --- | --- | --- | --- |
| T021-CONFIG-VZ5KW | test precedence and coercion | todo | - | - | - | - | - |
| T022-CONFIG-Q2WT0 | document the precedence order | todo | - | - | - | - | - |
