# @creadev.org/tasks

The task store, its rules, and the way off a single `TASKS.md`.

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

- **id** - `T<number>-<LANE>-<nonce>`. The number orders work globally; the lane
  namespaces it. The nonce is minted at allocation so two people cannot pick the
  same key in parallel.
- **status** - one of `todo`, `in progress`, `blocked`, `done`. Nothing else, and
  `blocked` is a real state rather than a note.
- **owner, updated, links** - optional; `-` when absent. `links` are refs like
  `#25`, `vant#809`, `dhaupin/appstruct#26`.
- The **column order is checked**. A parser that guesses turns a misplaced pipe
  into a silently wrong status, and a wrong status is the one thing this file
  exists to get right.

Rows are sorted by task number, so a diff shows an addition where it happened.

## The log

`log/<date>.md`, one file per day, headed `# <date>`. What shipped, what was
tried, what a row's status cannot say. This is the only part that grows by
append, which is what keeps it conflict-free.

## Commands

```sh
creadev-tasks check [dir]                  # validate (default: labs/tasks)
creadev-tasks mint --lane PAY --count 2    # print fresh keys
creadev-tasks index [dir]                  # rewrite the store README
creadev-tasks migrate <file> --out <dir>   # TASKS.md -> lane files
```

`check` exits 1 and names every problem with a file and line. It catches what a
careful read of one file cannot: the duplicate key, the number two lanes both
claimed, the report citing a task that does not exist.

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

0.1.0. The format, the rules, and the migration. Three repos use it: appstruct
(25 lanes, the source of the package), creadev-security and creadev-qos (one lane
each). No GitHub integration yet, which means a key in an open pull request is
not visible to `check` until the branch lands.

## Links

- [creadev.org](https://creadev.org) — the family
- [appstruct](https://appstruct.creadev.org) — the manager this ships with
- [docs.creadev.org/appstruct](https://docs.creadev.org/appstruct) — the manual
- [npmjs.com/package/@creadev.org/tasks](https://www.npmjs.com/package/@creadev.org/tasks)
