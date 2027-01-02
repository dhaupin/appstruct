# @creadev.org/tasks

> The task store, its rules, and the way off a single `TASKS.md`.

[Creadev](https://creadev.org) · [appstruct](https://appstruct.creadev.org) · [docs](https://docs.creadev.org/appstruct/tasks/) · [npm](https://www.npmjs.com/package/@creadev.org/tasks) · [appstruct npm](https://www.npmjs.com/package/appstruct) · [source](https://github.com/dhaupin/appstruct/tree/main/lib/tasks)

[![npm](https://img.shields.io/npm/v/@creadev.org/tasks)](https://www.npmjs.com/package/@creadev.org/tasks)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Creadev](https://img.shields.io/badge/Creadev-creadev.org-6f42c1)](https://creadev.org)

A store is a directory:

```
labs/tasks/
  README.md            generated index; do not edit
  CORE.md              one file per lane, one table per file
  PAY.md
  reserved.json        keys allocated but not yet rows; written by mint
  tasks.config.json    optional: which id family to mint
  log/2026-12-21.md    dated session notes; append-only
```

Why two files instead of one: a single table is edited by every branch that
ships anything, so every branch conflicts on the same lines. One file per lane
means an agent working on `PAY` never touches `CORE`'s diff, and a dated log
means two sessions on different days never touch the same file at all.

## Install

```sh
npm install @creadev.org/tasks
npx creadev-tasks check labs/tasks
```

Or import it:

```ts
import { validateStore, parseLane, formatLane, mintKeys } from '@creadev.org/tasks'
```

## The lane file

```md
# PAY

| id | title | status | owner | updated | links |
| --- | --- | --- | --- | --- | --- |
| T052-PAY-EJ2DK | a provider-agnostic payment rail | in progress | openhands | 2026-12-21 | appstruct#25 |
```

- **id** - three families, one shape. In the **slot** family the token is a
  five-character minute slot, so two agents cannot collide and nothing needs
  renumbering. In the **serial** family it is a number that orders work and costs
  coordination (two agents in different clones mint the same one), which is why
  the nonce exists: it is minted at allocation so two people cannot pick the same
  key in parallel. In the **human** family (`T052-PAY`) there is no nonce and the
  key reads out loud, at the cost of allocating in one place - a merge that
  produces two `T052` rows is refused, not repaired. `labs/tasks/tasks.config.json`
  picks one (`{"id":{"family":"slot","epoch":"2026-01-01"}}`, or
  `{"id":{"family":"human","numbers":"lane"}}`); absent means serial, which is
  what every store predates a profile. A lane may be a path
  (`T052-PAY-STRIPE-CHARGE`), and because a five-character base32 tail is always a
  nonce, a lane whose last segment looks like one is refused rather than
  misread.
- **status** - one of `todo`, `in progress`, `blocked`, `cancelled`, `done`.
  Nothing else, and `blocked` is a real state rather than a note. `cancelled` is a
  tombstone: the row keeps its key (the key is in branch names and logs) and is
  counted apart from `done`, because nothing was built.
- **owner, updated, links** - optional; `-` when absent. `links` are refs like
  `#25`, `vant#809`, `dhaupin/appstruct#26`, a task key (`T052-PAY-EJ2DK`) or a
  sibling repo's key (`vant:T009-PAY-11111`), so one task can name what it
  blocks on. Because a key is a real edge, `check` walks them: a loop is
  `cycle`, and a `blocked` row that names no key at all is `external-blocker` -
  allowed, and said once, so nobody reads `blocked` as "someone is on it". A key
  in one of this store's own lanes has to land on a row: `check` reports
  `dangling-link` when it does not, and `--strict` fails on it. A sibling repo's
  key is a reference and is not graded.
- A cell holds no control or bidi character, and nothing that renders invisibly:
  U+0000-U+001F, U+007F-U+009F, U+00AD, U+061C, U+180E, U+200B-U+200F,
  U+2028-U+202E, U+2060-U+2069, U+FEFF. `list` prints titles to a terminal and a
  docs site renders them, so an escape sequence is a terminal hijack, a
  right-to-left override is a filename that reads backwards, and U+2028 ends a
  line in a renderer without ending one in the file. `add` refuses them, `fmt`
  refuses to emit them, and `check` reports `control-char`.
- A date is a day that exists. `updated`, a `log/<date>.md` name, a `## <date>`
  section in a migration and a reservation's `at` are checked by round trip, so
  `2026-02-30` is refused rather than rolled over to March 2 by `Date`.
- The **column order is checked**. A parser that guesses turns a misplaced pipe
  into a silently wrong status, and a wrong status is the one thing this file
  exists to get right.

Rows are sorted by family then token, so a diff shows an addition where it happened.

## The log

`log/<date>.md`, one file per day, headed `# <date>`. What shipped, what was
tried, what a row's status cannot say. This is the only part that grows by
append, which is what keeps it conflict-free.

## Commands

```sh
creadev-tasks check [dir] [--strict] [--reports <dir>] [--json]
creadev-tasks list  [--status todo] [--lane PAY] [--owner x] [--json]
creadev-tasks next  [--lane PAY] [--limit 1] [--json] [--claim runner-1]
creadev-tasks add   --lane PAY --title "..." [--key T052-PAY-EJ2DK] [--owner x] [--json]
                    [--link #25] [--date YYYY-MM-DD | --wall "<stamp>"]
creadev-tasks claim <KEY> --owner x [--force] [--json]  # take a row, or say who has it
creadev-tasks release <KEY> [--status todo]     # drop the owner; todo requeues it
creadev-tasks close <KEY> [--link #26]         # status done, links unioned
creadev-tasks set   <KEY> [--status ...] [--owner ...] [--title ...] [--link ...]
                    [--blocked-by <KEY>]
creadev-tasks log   --title "..." --body "..."   # append to log/<date>.md
                                                 [--date ... | --wall "<stamp>"]
creadev-tasks mint  --lane PAY --count 2 [--owner x]  # allocate and record keys
creadev-tasks fmt   [dir]                     # rewrite rows and the README canonically
creadev-tasks index [dir]                     # rewrite the store README only
creadev-tasks upgrade [dir] --to v2           # rewrite every lane into v2 columns
creadev-tasks export  [dir] --tres <dir> [--check]  # the tresridge view
creadev-tasks migrate <file> --out <dir>      # TASKS.md -> lane files
```

Every command takes `--dir`, and a flag the command does not take is an error:
`add --ownr openhands` used to write a row with no owner and say nothing.

`check` exits 1 and names every problem with a file and line. Row order is one of
them: a file the command wrote is sorted by key, so an unsorted file is a hand
edit. `fmt` repairs that and the generated index, and refuses anything a rewrite
cannot fix (a duplicate key, a bad status, a key in the wrong lane). It catches
what a careful read of one file cannot: the duplicate key, the serial number two
lanes both claimed, the report citing a task that does not exist.

The receipts are read beside the store (`../reports`, or `--reports <dir>`) as a
tree, and every receipt is graded against the rows. A store that was migrated out
of a notebook has receipts that predate it, so the store says which of them are
history:

```json
{ "reports": { "archive": ["../reports/archive"] } }
```

A receipt under a declared archive is counted and not read: `check` prints
`121 receipt(s) archived` and grades everything else, so a new receipt in the
graded directory cannot hide in the archive by accident. There is no date knob
because a receipt has no date to read - it is named for its key, carries no
frontmatter, and a file's mtime in CI is the checkout. An archive that is not
there is an error rather than an empty archive, because a typo in the
declaration would put 600 errors back or silently grade nothing.

A **warning** is a store that is correct but owes a decision - a stale generated
index, a key that predates nonces, an allocation that never became a row - and
passes unless `--strict`, which is what CI asks for.

The `updated` cell is a **day in the row's own zone**, not the UTC one. The CLI reads its
clock as a [timestruct](https://timestruct.creadev.org) stamp and takes that stamp's `date`, so a
row filed at 20:30 in New York is dated the 27th even though `new Date().toISOString()` says the
28th. `--wall "<stamp>"` pins the reading (a stamp from a log line, another host, a test), and
`--date YYYY-MM-DD` is the literal backfill for a migration. Anything that is not a stamp is
refused: a bare ISO instant has no zone, so it cannot answer a zoned day.

`timestruct` is a runtime dependency, so the package needs Node 20.19 or newer - the floor where
CommonJS may `require()` an ES module - and both build lanes ship.

`add` is the command to use instead of typing a row. It mints the key, refuses a
title the table cannot represent (a pipe splits the cell, a newline ends the row,
a control character is a hijack), checks the status, the date and every link,
parses the lane it just formatted and refuses to write a row `check` would
reject, and prints the key so the shell can keep it:

```sh
K=$(creadev-tasks add --lane PAY --title "write the producer" --link #26)
creadev-tasks close "$K" --link dhaupin/appstruct#34
```

Both adopters hand-wrote their first rows, and one of them minted `T001` twice in
a single lane. The format cannot stop that; the command can.

## Allocating a key before the branch

The protocol is "allocate the key first, put it in the branch name, the PR title
and the report filename". `mint` writes the allocation to `reserved.json`, so the
next mint in the same checkout knows the number is gone:

```sh
K=$(creadev-tasks mint --lane PAY --owner openhands)   # T052-PAY-EJ2DK, recorded
git switch -c "fix/$K"
creadev-tasks add --key "$K" --title "write the producer"   # consumes it
```

`add --key` marks the reservation `released` and keeps the entry, so the number is
never handed out again. Two entries with the same number after a merge are the
signal that two branches allocated at once - re-mint one *before* it lands, which
is the only moment renumbering is allowed.

`reserved.json` is shared, so two branches that both mint conflict on it. That
conflict is the point: it is small, mechanical, and it is the duplicate arriving
before the merge instead of after.

## Taking a row so two agents do not start it twice

```sh
creadev-tasks claim T052-PAY-EJ2DK --owner openhands   # refuses if held by someone else
creadev-tasks claim T052-PAY-EJ2DK --owner openhands --force  # take it over, reports the old owner
creadev-tasks release T052-PAY-EJ2DK                   # drop the owner, keep the status
```

A claim is a refusal, not a lock: a process cannot hold a file across a branch,
so the row says who is on it and a second claim of the same row is refused. A
`done` row has to be reopened before it can be claimed.

## Driving it from a program

An orchestrator does not need to know the board's rules if the board answers the
one question it has: what can start now. `next` is that answer, and the rule lives
here rather than in each runner, because two runners that each decide for
themselves what "ready" means will disagree about one row and either work it twice
or never.

```sh
creadev-tasks next --lane PAY --json          # what is claimable, and what is waiting
creadev-tasks next --claim runner-1           # take the first one, under the lock
creadev-tasks release T052-PAY-EJ2DK --status todo   # a run died; put it back
```

A row is claimable when it is `todo`, has no owner, and every blocker it names is
`done`. Blockers are `blocked_by` plus any key in `links` - v1 had no column, so a
key in `links` still counts. A blocker this store cannot see is not ready: a
sibling store's key (`vant:T009-PAY-11111`) and a key no row declares both hold
the row back, because starting work another board already did is worse than
waiting. `blocked` is a person saying "do not start this", so it stays out of the
queue even when its blockers are done.

`--json` prints both halves, so a runner can plan as well as pull:

```json
{ "claimable": [ { "id": "T052-PAY-EJ2DK", "title": "..." } ],
  "waiting": [ { "id": "T053-PAY-11111", "waitingOn": ["T052-PAY-EJ2DK"] } ] }
```

`next --claim` takes the row with the same lock `claim` uses, so two runners
polling at once cannot both get it, and exits 1 when nothing is claimable.

### The same rule as a library

A program that already holds the board - an orchestrator, an agent runtime - does
not have to shell out. `nextTasks` is the rule `next` runs, exported, so there is
one answer and not two:

```ts
import { writeFileSync } from 'node:fs'
import { nextTasks, readStore, claimTask, formatLane } from '@creadev.org/tasks'

const store = readStore({ dir: 'labs/tasks' })
const { claimable } = nextTasks(store.report.tasks, { lane: 'PAY', limit: 1 })
if (claimable.length) {
  const claimed = claimTask(store.report.tasks, claimable[0].id, 'runner-1')
  writeFileSync('labs/tasks/PAY.md', formatLane('PAY', claimed.tasks, 'v2'))
}
```

`claimable` is what can start now; `waiting` names each row that cannot and the
blockers it waits on. The claim is the decision, not the poll: a row another
process took between the two calls is refused by `claimTask`, which is why the
queue is not a reservation. `nextTasks` ships with the package's own
`scripts/consumer-check.mjs`, which claims a row through the built export on both
the ESM and CommonJS loaders and then runs `check` on what it wrote.

### A journal, so a reader does not have to poll

Polling answers "what is claimable now" and forgets everything that already
happened. A runner that was down for an hour cannot tell a row that was claimed
and closed from one that never existed. Pass `--journal <path>` to any writer and
it appends what it did to a JSONL file - `@creadev.org/event`'s journal, so
sequence numbers continue across restarts and a torn last line from a killed
process is expected rather than corruption:

```sh
creadev-tasks claim T052-PAY-EJ2DK --owner runner-1 --journal /var/lib/tasks/events.jsonl
creadev-tasks close T052-PAY-EJ2DK --journal /var/lib/tasks/events.jsonl
```

```json
{"seq":1,"at":1798679166917,"type":"task.claimed","data":{"id":"T052-PAY-EJ2DK","status":"in progress","owner":"runner-1"}}
```

The types are `task.added`, `task.claimed`, `task.released`, `task.changed`,
`task.closed` and `log.appended`. A reader keeps `lastSeq()` as its checkpoint and
resumes with `read({ from: checkpoint + 1 })`. The lane file is written first: a
row on disk with no event is a row `check` still sees, where an event for a row
nobody wrote is a phantom. If the append throws the command fails rather than
pretending the journal kept up. No `--journal`, no file - the store stays a
directory of markdown.

Every writer also takes `--json`, which prints the row it just wrote instead of a
line about it, so a runner that claims a row gets the row back rather than
parsing `T052-PAY-EJ2DK in progress runner-1`. A run
that dies between `claim` and `close` leaves a row in progress with no owner:
`release --status todo` puts it back, and `release` alone deliberately does not,
because releasing is not finishing.

## Two writers at once

Every command that writes takes `<store>/.lock` first - a directory, because
`mkdir` is atomic - and writes through a temp file and `rename`. Without it, eight
parallel `add`s read the same rows and left five of them. `mint` reads, mints and
reserves under one lock, which is what makes the allocation durable.
`scripts/concurrency-check.mjs` runs the race in CI:

```sh
npm run build && node lib/tasks/scripts/concurrency-check.mjs
```

## Which component owns which lane

A repo that hosts several packages needs one answer to "where does a change to
`payments` go". Declare it once, in `labs/tasks/components.json`:

```json
{
  "components": { "payments": "PAY", "tasks": "CORE" },
  "areas": { "CORE": "repo-level work", "SITE": "the docs site" }
}
```

Two components in the appstruct tree do not follow the "name uppercased" rule:
`payments` keeps the `PAY` lane it already had, and `tasks` shares `CORE` because
its work is repo-level. With the map in place, a doc contract check can refuse
three things: a component with no lane, a doc that names a lane file that is not
there, and a lane file nothing owns.

## Adopting it in a repo that has a `TASKS.md`

```sh
npx creadev-tasks migrate labs/TASKS.md --out labs/tasks --date 2026-12-21
npx creadev-tasks check labs/tasks
npx creadev-tasks index labs/tasks
```

The migration moves each row into the lane its key already names, and moves the
free-text note column into `log/<run-date>.md` - the notes are the valuable half,
so they are carried rather than dropped. Rows become id, title, status. A section
whose heading is not a date (`## Initial stamp`) is carried too, under the run
date, and so is the prose above the first heading, which is where the older repos
keep the paragraph saying what the file is for. Nothing is dropped, including the
retired file's own intro: deciding which prose was worth keeping is how a
migration loses the sentence that explains the repo.

### A repo that kept a notebook, not a table

Every other repo in this family - bridgestruct, tresridge, backstruct,
packstruct, memstruct, `.this`, timestruct - used `labs/TASKS.md` as a session
log. There is no table to convert, and a store built from one would hold nothing
while the gate said PASS. Name the lane the open work belongs to and the prose
comes across as history:

```sh
npx creadev-tasks migrate labs/TASKS.md --out labs/tasks --lane BRIDGE --date 2026-12-20
```

That writes `log/<date>.md` with every section and opens `BRIDGE.md` empty, then
writes the index, so the new store passes `check --strict` with nothing else run.
Without `--lane` the migration refuses and exits 1, naming the flag: a session log
with keys in prose (synmergia's 11k-line ledger cites 43) would otherwise become a
store that holds nothing and passes every check.

A dated section keeps its day and its heading: `## 2026-12-14b -- round 117`
becomes `log/2026-12-14.md` under `## 2026-12-14b -- round 117`, because the
suffix is a session id inside the day, not a different day.

The prose keeps its links, re-expressed for where it now lives. A notebook in
`labs/` that writes `[the report](./reports/T161-SYN-EK3E2_WORLD_RIVALS.md)` is
migrated into `labs/tasks/log/`, one directory deeper, so that link would resolve
to `labs/tasks/log/reports/...` and be dead. A relative link is relative to the
file holding it, so it moves with the file: the migration rewrites `./x`, `../x`
and a bare `x` alike, keeps the title and any `#anchor`, and leaves absolute
paths, URLs and fragments alone. synmergia's adoption shipped 124 of these into
13 log files, and only its own docs link gate would have said so.

If a repo keeps per-package tables, migrate them into the same root store and
delete the package copies: one lane must live in exactly one file, or a
duplicate key can hide in a store the check never reads.

Then declare what the store already is, in `tasks.config.json`: the family its
rows are in, and where the receipts it inherited are kept.

```json
{
  "id": { "mode": "diff" },
  "reports": { "archive": ["../reports/archive"] }
}
```

A store whose rows are slot keys that declares no family still reads - the
tolerance is dated, not permanent - but `check --strict` reports
`undeclared-family` until it does, and the first gate an adopter runs is the one
that decides whether they keep it.

## Status

0.3.0. The format, the rules, the reservations and the migration. Four stores use
it: appstruct (25 lanes, the source of the package), mycelium (17 lanes, 366
numbered rows, the largest), vant and synmergia. Two standalone repos that
adopted it - creadev-security and creadev-qos - were folded into appstruct and
deleted, so their lanes live here now.

Known limits:

- No GitHub integration, so a key in an open pull request is not visible to
  `check` until the branch lands. `mint`'s reservation file is the substitute.
- A number is global unless `tasks.config.json` says `{"id":{"numbers":"lane"}}`.
  A store can also name a profile instead of its knobs - `solo` (human keys,
  counted per lane), `team` (serial, global) or `fleet` (slot) - and a knob set
  beside it wins. `id.accepts` says which families the store *reads*: a store
  promoted from serial to slot keeps reading its own history by naming both, and
  one that does not gets `undeclared-family` until 2027-06-01.
  mycelium holds 29 numbers in two lanes each and has always been lane-scoped;
  a store that mixed both would need a per-key answer, which this does not have.
- Report checking grades keys in the store's own lanes. A key in a lane the store
  does not have is a reference to a sibling repo, and is not graded.
- A lane can carry a TAG: `T0G2MM-SYN-SCALE-TVBTF` is lane `SYN` plus the work
  `SCALE`, and it belongs in `SYN.md` when the store declares the word -
  `{"id":{"tags":["SCALE","ART"]}}`. A tag is a declared word, never a shape,
  because the last segment of a lane path is also where a truncated nonce lands:
  `T052-PAY-EJ2D` reads as a key in lane `PAY-EJ2D` and stays `wrong-lane`
  however many tags a store declares. Absent, a store reads exactly as before.

## Links

- [creadev.org](https://creadev.org) — the family
- [appstruct](https://appstruct.creadev.org) — the manager this ships with
- [docs.creadev.org/appstruct](https://docs.creadev.org/appstruct) — the manual
- [npmjs.com/package/@creadev.org/tasks](https://www.npmjs.com/package/@creadev.org/tasks)

## License

MIT
