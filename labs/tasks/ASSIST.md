# ASSIST

One row per task. Column order is fixed and checked. `status` is one of
`todo`, `in progress`, `blocked`, `cancelled`, `done`; `links` is space-separated
refs. What shipped belongs in `log/<date>.md`, not in a row.
`created` is when the row arrived and may be empty for work older than the column;
`blocked_by` holds keys only - a sibling store's key is `vant:T009-PAY-11111`, and an issue number belongs in `links`.

| id | title | status | owner | created | updated | links | blocked_by |
| --- | --- | --- | --- | --- | --- | --- | --- |
| T0G00M-ASSIST-JJ4R3 | build the @creadev.org/assistant frame: guide, inbox, toolbelt, memory, runner | done | buffy | 2026-12-30 | 2026-12-30 | #128 | - |
| T0G00X-ASSIST-49GMC | decide whether a turn should see its own tool results | todo | - | 2026-12-30 | 2026-12-30 | - | - |
| T0G00X-ASSIST-6PHTR | cut @creadev.org/tasks so nextTasks is on the registry | todo | - | 2026-12-30 | 2026-12-30 | #132 | - |
| T0G00X-ASSIST-GZ8FV | decide whether memory needs a ceiling | todo | - | 2026-12-30 | 2026-12-30 | - | - |
| T0G00X-ASSIST-R2TYR | decide whether the runner should retry a refused tool | todo | - | 2026-12-30 | 2026-12-30 | - | - |
| T0G00X-ASSIST-XN7RC | prove the traveller contract against a real vant traveller | todo | - | 2026-12-30 | 2026-12-30 | - | - |
| T0G03Y-ASSIST-SMC42 | the traveller vocabulary, caps and continuation, and the loop breaker | done | buffy | 2026-12-30 | 2026-12-30 | #131 | - |
