# CORE

One row per task. Column order is fixed and checked. `status` is one of
`todo`, `in progress`, `blocked`, `cancelled`, `done`; `links` is space-separated
refs. What shipped belongs in `log/<date>.md`, not in a row.
`created` is when the row arrived and may be empty for work older than the column;
`blocked_by` holds keys only - a sibling store's key is `vant:T009-PAY-11111`, and an issue number belongs in `links`.

| id | title | status | owner | created | updated | links | blocked_by |
| --- | --- | --- | --- | --- | --- | --- | --- |
| T001-CORE-YWFYC | appstruct layout: `adapters/`, `connectors/`, `services/`, `srv/`, `sidecar/` | done | - | - | - | - | - |
| T002-CORE-EN7NJ | `appstruct.json` registry and resolver | in progress | runner-1 | - | 2026-12-30 | - | - |
| T003-CORE-Z7YG8 | CLI: `bin/appstruct` | in progress | runner-2 | - | 2026-12-30 | - | - |
| T004-CORE-EVYWS | sidecar process boundary | in progress | - | - | - | - | - |
| T005-CORE-A805A | `appstruct check --components` | done | - | - | - | - | - |
| T006-CORE-70CZM | component repo rendering | done | - | - | - | - | - |
| T007-CORE-XN52A | version plan: per component plus a master | done | - | - | - | - | - |
| T008-CORE-E03BM | decide `framework`'s fate | done | - | - | - | - | - |
| T043-CORE-82HG8 | sidecar transport: stdio | done | - | - | - | - | - |
| T044-CORE-2HFME | sidecar transport: loopback HTTP | done | - | - | - | - | - |
| T045-CORE-79CZB | schema resolver | done | - | - | - | - | - |
| T046-CORE-AGBWN | trust tiers | done | - | - | - | - | - |
| T047-CORE-SMYJC | `appstruct init` / `add` / `lock` | todo | - | - | - | - | - |
| T048-CORE-E7091 | first manual publish of the 15 components | todo | - | - | - | - | - |
| T049-CORE-0BJY6 | cut appstruct 0.9.0 | todo | - | - | - | - | - |
| T050-CORE-Y23MM | typed config and `bind` members | todo | - | - | - | - | - |
| T057-CORE-8Y0TP | port the hardening `vant` has since built | done | openhands | - | 2026-12-21 | appstruct#22 appstruct#31 | - |
| T058-CORE-V6AV9 | retire `labs/TASKS.md` for `labs/tasks/<LANE>.md` | done | openhands | - | 2026-12-21 | appstruct#30 | - |
| T059-CORE-YTJMW | ship `@creadev.org/tasks`: lane file codec, keys, rule set, CLI | done | openhands | - | 2026-12-21 | appstruct#30 | - |
| T060-CORE-JQH21 | migrate 17 per-package tables into one store and retire `scripts/task_ids.py` | done | openhands | - | 2026-12-21 | appstruct#30 | - |
| T061-CORE-ER97T | `battery` job cannot install `coreforge@1.10.0` (not on npm); every `test` run since 01:52 is red for that alone | todo | - | - | 2026-12-21 | appstruct#34 | - |
| T062-CORE-1FF3F | publish @creadev.org/tasks, then point the adopters at npx instead of an appstruct checkout | done | openhands | - | 2026-12-22 | dhaupin/appstruct#30 #51 | - |
| T063-CORE-G6F46 | First publish of db, payments, runtime and tasks: a one-time token bootstrapped all four | done | - | - | 2026-12-21 | - | - |
| T064-CORE-8V67R | Decide the dormant lib/security (0.3.4) and lib/qos (0.4.0) entries in release.packages now that both have their own repos at 0.3.5 | done | - | - | 2026-12-22 | #51 | - |
| T065-CORE-HBB1H | Re-render appstruct publish.yml when coreforge 1.10.0 lands: release.packages lists db, payments and tasks, and the rendered PACKAGES line does not | done | - | - | 2026-12-22 | #24 #51 | - |
| T066-CORE-AZ4GC | Register npm trusted publishers for the six published packages: npm trust refuses without a 2FA code | done | dhaupin | - | 2026-12-21 | - | - |
| T067-CORE-59PE0 | appstruct's own first publish waits on coreforge 1.10.0: prepublishOnly runs sync:check | todo | - | - | 2026-12-21 | - | - |
| T068-CORE-S3VMC | node_modules is tracked as a symlink to /tmp/deps/node_modules | done | - | - | 2026-12-22 | #51 | - |
| T069-CORE-QPG6P | README standard: one link bar (creadev, appstruct site, docs, npm, appstruct npm, source) on every package | done | - | - | 2026-12-21 | - | - |
| T070-CORE-GR0AZ | The six published versions still carry the old README: a patch release is what updates the npm pages | in progress | openhands | - | 2026-12-21 | - | - |
| T071-CORE-1B4Z4 | No per-component docs pages exist for db, payments, runtime and tasks, so their README docs links answer 404 | done | openhands | - | 2026-12-21 | - | - |
| T072-CORE-9C7TA | Cut appstruct 1.0.0 and the sixteen component patches, then tag all: one tag per package, v<version> for the root | in progress | openhands | - | 2026-12-21 | - | - |
| T0G05B-CORE-PYK04 | finish @creadev.org/tasks 0.5.0: nextTasks exported and documented, the closing edges, the cut prepared | done | - | 2026-12-30 | 2026-12-30 | #132 | - |
| T0G084-CORE-E29A2 | @creadev.org/tasks 0.5.1: the bin shim runs, a migrated store can declare its receipts as history, and migrate carries its links | done | buffy | 2026-12-31 | 2026-12-31 | #134 #133 #135 | - |
