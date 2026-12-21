# ESCROW

One row per task. Column order is fixed and checked. `status` is one of
`todo`, `in progress`, `blocked`, `done`; `links` is space-separated
refs. What shipped belongs in `log/<date>.md`, not in a row.

| id | title | status | owner | updated | links |
| --- | --- | --- | --- | --- | --- |
| T025-ESCROW-3JW88 | test the budget, hold and quota paths | todo | - | - | - |
| T026-ESCROW-JPZ2H | decide what `execute` does when the operation fails | todo | - | - | - |
| T073-ESCROW-4APPR | An approval cannot unlock `execute`: the operation on `approvalRequired` is refused outright and the approval records are never read | todo | - | 2026-12-21 | - |
| T074-ESCROW-5DEAD | `creditMode` and `holdTimeout` are accepted and never read, so an overdraft cannot be configured and a hold never expires on its own | todo | - | 2026-12-21 | - |
