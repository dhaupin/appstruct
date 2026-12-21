# PRD — tasks

## Problem

Task tracking in this family was a single `labs/TASKS.md` per repo, plus one per
package. Three failures came out of that, in order of cost:

1. **Every branch conflicted.** A table row's status cell is one line; the second
   branch to touch it conflicts. In one session that was five merges, each
   "resolved" by keeping the whole file from one side - which silently discarded
   the other side's edits.
2. **The note column absorbed everything.** Because there was nowhere else to
   write "what shipped", the last column grew, and every edit to it was an edit
   to the same cell as everyone else.
3. **The checks were per-file.** `task_ids.py` scanned `labs/TASKS.md` and
   `lib/*/labs/TASKS.md` and could not see a key duplicated across two stores, so
   a task could exist twice with one hidden from the check that was supposed to
   find it.

## Design

A **store** is a directory. **One file per lane** (`<LANE>.md`), one table per
file, a fixed column order, rows sorted by number. **One file per day** of notes
(`log/<date>.md`), which only ever grows.

- Two lanes never share a diff.
- Two sessions on different days never share a file.
- The only shared file is the generated index, which nobody edits.

### Row

`id | title | status | owner | updated | links`

`status` is `todo`, `in progress`, `blocked`, `done`. `blocked` is a state so
that a stalled task is not a `todo` with a comment. Notes are not a column: what
shipped goes to the log.

### Keys

`T<number>-<LANE>-<nonce>`. The number is a global counter (the check refuses one
number claimed by two lanes), the lane namespaces it, and the nonce is minted at
allocation so two allocators cannot pick the same key in parallel. Crockford
Base32, five characters, no I/L/O/U.

## Validation

Structural, per file: the heading matches the file name, the header is exactly
the six columns in order, the separator exists, every row has six cells, the id
parses, the id's lane matches the file, the status is one of the four, dates are
`YYYY-MM-DD`, links are refs.

Store-wide: no duplicate key, no number in two lanes, no two-digit number written
in prose, no report citing a task no lane lists.

## Migration

`migrate <file> --out <dir> --date <date>`: rows land in the lane their key
already names; the note column is carried into `log/<date>.md`; `## Session
<date>` sections become `log/<date>.md`. Reported, not guessed: an unknown
status is recorded as `todo` and named in the output.

Per-package tables are migrated into the same root store and the package copy is
deleted: **one lane lives in exactly one file**, or a duplicate hides in a store
the check never reads.

## Non-goals

- Not a project manager. No estimates, no sprints, no burndown.
- Not a database. The files are the source of truth and they are diffed.
- No GitHub sync in 0.1.0. Scanning open pull requests for keys stays with
  `scripts/task_ids.py` in repos that have it until this package does it better.

## Success

A branch that ships work touches exactly one lane file plus one log file, and a
merge never conflicts on either.
