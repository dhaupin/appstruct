# LIB

One row per task. Column order is fixed and checked. `status` is one of
`todo`, `in progress`, `blocked`, `cancelled`, `done`; `links` is space-separated
refs. What shipped belongs in `log/<date>.md`, not in a row.
`created` is when the row arrived and may be empty for work older than the column;
`blocked_by` holds keys only - an issue number belongs in `links`.

| id | title | status | owner | created | updated | links | blocked_by |
| --- | --- | --- | --- | --- | --- | --- | --- |
| T009-LIB-3EVHT | build the library in one command, stop shipping compiled tests | done | - | - | - | - | - |
| T010-LIB-Y99Z8 | cut the framework/runtime cycle | done | - | - | - | - | - |
| T011-LIB-ZJN6H | replace sandbox's placeholder test | done | - | - | - | - | - |
| T012-LIB-N27GP | READMEs describe the code, fix escrow's Node crash | done | - | - | - | - | - |
| T0FX1J-LIB-YE9DW | write the task-relation PRD: direction, cycles, blocked | in progress | - | - | 2026-12-20 | dhaupin/appstruct#120 | - |
| T0FX1J-LIB-YFB1G | commit the hostile-input probes as a corpus per package | in progress | - | - | 2026-12-20 | dhaupin/timestruct#18 dhaupin/appstruct#119 | - |
| T0FX1J-LIB-ZMZJX | give every compat shim a death date with backstruct | in progress | - | - | 2026-12-20 | dhaupin/appstruct#120 | - |
| T0FX2W-LIB-AKAF5 | relations: blocked_by, cycles refused, blocked needs a blocker | done | - | - | 2026-12-20 | dhaupin/appstruct#120 | - |
| T0FX2W-LIB-DJ6TR | migration: migrate --to v2 and the three back.json entries | done | - | - | 2026-12-20 | dhaupin/appstruct#120 | - |
| T0FX2W-LIB-TBEXA | interop: tresridge reads lane files, backstruct names a store | todo | - | - | 2026-12-20 | dhaupin/appstruct#120 | - |
| T0FX2W-LIB-VHTYA | ids: a human family that mints T001, and lane paths two levels deep | done | - | - | 2026-12-20 | dhaupin/appstruct#120 | - |
| T0FX33-LIB-4WJ37 | profiles: solo, team, fleet - one knob, declared enforcement | done | - | - | 2026-12-20 | dhaupin/appstruct#120 | - |
| T0FX37-LIB-6WS0Z | records: .this holds the memory, the rows hold the state | todo | - | - | 2026-12-20 | dhaupin/appstruct#120 | - |
| T0FX3F-LIB-YMEWF | packs: the board is the arming ceremony for armedByKey | todo | - | - | 2026-12-20 | dhaupin/appstruct#120 | - |
| T0FX3M-LIB-50RE8 | placement: stay in appstruct through v2, with the extraction triggers named | todo | - | - | 2026-12-20 | dhaupin/appstruct#120 | - |
| T0FX3M-LIB-RV623 | ports: Store, Clock, Lock, Refs, Records, Packs - so tasks can be built on | todo | - | - | 2026-12-20 | dhaupin/appstruct#120 | - |
| T0FX6X-LIB-2JAKM | memstruct: export/import the board as a memory store | todo | - | - | 2026-12-20 | dhaupin/appstruct#120 | T0FX37-LIB-6WS0Z |
| T0FX6X-LIB-PV1WV | format: add created, so the board can say how long work has been open | done | - | - | 2026-12-20 | dhaupin/appstruct#120 | - |
| T0FX6Z-LIB-NXWXC | memstruct: name .this for provenance and packstruct for packaging | todo | - | - | 2026-12-20 | dhaupin/appstruct#120 dhaupin/memstruct#72 | - |
