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

- **id** - `T<token>-<LANE>-<nonce>`. In serial mode the token is a number that
  orders work globally and costs coordination (two agents in different clones
  mint the same one); in diff mode it is a five-character minute slot, so two
  agents cannot collide and nothing needs renumbering. `labs/tasks/tasks.config.json`
  selects the mode (`{"id":{"mode":"diff","epoch":"2026-01-01"}}`); absent means
  serial. The lane
  namespaces it. The nonce is minted at allocation so two people cannot pick the
  same key in parallel.
- **status** - one of `todo`, `in progress`, `blocked`, `done`. Nothing else, and
  `blocked` is a real state rather than a note.
- **owner, updated, links** - optional; `-` when absent. `links` are refs like
  `#25`, `vant#809`, `dhaupin/appstruct#26`.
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
creadev-tasks check [dir]                     # validate (default: labs/tasks)
creadev-tasks list  [--status todo] [--json]  # what is open, by lane
creadev-tasks add   --lane PAY --title "..." [--owner x] [--link #25]
                                                 [--date YYYY-MM-DD | --wall "<stamp>"]
creadev-tasks close <KEY> [--link #26]        # status done, links unioned
creadev-tasks set   <KEY> [--status ...] [--owner ...] [--title ...] [--link ...]
creadev-tasks log   --title "..." --body "..."   # append to log/<date>.md
                                                 [--date ... | --wall "<stamp>"]
creadev-tasks mint  --lane PAY --count 2      # print fresh keys
creadev-tasks fmt   [dir]                     # rewrite rows and the README canonically
creadev-tasks index [dir]                     # rewrite the store README only
creadev-tasks migrate <file> --out <dir>      # TASKS.md -> lane files
```

`check` exits 1 and names every problem with a file and line. Row order is one
of them: a file the command wrote is sorted by key, so an unsorted file is a
hand edit. `fmt` repairs that and the generated index, and refuses anything a
rewrite cannot fix (a duplicate key, a bad status, a key in the wrong lane). It
also checks the generated index against the rows, so a summary cannot outlive the
table it summarises. It catches what a
careful read of one file cannot: the duplicate key, the serial number two lanes both
claimed, the report citing a task that does not exist.

The `updated` cell is a **day in the row's own zone**, not the UTC one. The CLI reads its
clock as a [timestruct](https://timestruct.creadev.org) stamp and takes that stamp's `date`, so a
row filed at 20:30 in New York is dated the 27th even though `new Date().toISOString()` says the
28th. `--wall "<stamp>"` pins the reading (a stamp from a log line, another host, a test), and
`--date YYYY-MM-DD` is the literal backfill for a migration. Anything that is not a stamp is
refused: a bare ISO instant has no zone, so it cannot answer a zoned day.

`timestruct` is a runtime dependency, so the package needs Node 20.19 or newer - the floor where
CommonJS may `require()` an ES module - and both build lanes ship.

`add` is the command to use instead of typing a row. It mints the key, refuses a
title the table cannot represent (a pipe splits the cell, a newline ends the row),
checks the status, the date and every link, and prints the key so the shell can
keep it:

```sh
K=$(creadev-tasks add --lane PAY --title "write the producer" --link #26)
creadev-tasks close "$K" --link dhaupin/appstruct#34
```

Both adopters hand-wrote their first rows, and one of them minted `T001` twice in
a single lane. The format cannot stop that; the command can.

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
date, rather than lost: only the retired file's own intro prose is dropped.

A repo that used the file as a notebook and never had a table migrates to a log
and no lanes; add a lane file when the first task exists.

If a repo keeps per-package tables, migrate them into the same root store and
delete the package copies: one lane must live in exactly one file, or a
duplicate key can hide in a store the check never reads.

## Status

0.1.0. The format, the rules, and the migration. One repo uses it: appstruct, 25
lanes, the source of the package. The two standalone repos that adopted it -
creadev-security and creadev-qos - were folded into appstruct and deleted, so
their lanes live here now. No GitHub integration yet, which means a key in an
open pull request is not visible to `check` until the branch lands.

## Links

- [creadev.org](https://creadev.org) — the family
- [appstruct](https://appstruct.creadev.org) — the manager this ships with
- [docs.creadev.org/appstruct](https://docs.creadev.org/appstruct) — the manual
- [npmjs.com/package/@creadev.org/tasks](https://www.npmjs.com/package/@creadev.org/tasks)

## License

MIT
