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

`id | title | status | owner | updated | links` was v1. The v2 file adds
`created` and `blocked_by` either side of `updated`, and a store reads both: a
lane migrates when its owner says so (`upgrade --to v2`), and `mixed-shape` is a
warning rather than a failure because a store half-migrated is a store mid-pass.

`status` is `todo`, `in progress`, `blocked`, `cancelled`, `done`. `blocked` is a
state so that a stalled task is not a `todo` with a comment; `cancelled` is a
tombstone that keeps its key and counts apart from `done`. Notes are not a
column: what shipped goes to the log.

`blocked_by` holds keys only. A sibling repo's key (`vant:T009-PAY-11111`) is
written with its store prefix and is a reference this store cannot walk, which is
not the same as naming nothing; an issue number is refused, because a blocker
the store cannot check is a blocker that is not there.

### Keys

`T<number>-<LANE>-<nonce>`. The token is either a serial number or a slot (the
minute since an epoch, five Crockford base32 characters), the lane namespaces it
and may be a path (`PAY-STRIPE`), and the nonce is minted at allocation so two
allocators cannot pick the same key in parallel - Crockford base32, five
characters, no I/L/O/U. A key is a citation: it is never renumbered, so the
store reads the families it has history in (`id.accepts`) as well as the one it
mints.

## The queue

`next` is the question an orchestrator has - what can start now - and `nextTasks`
is the same rule as an export, so a runner does not answer it a second time and
disagree. A row is claimable when it is `todo`, unowned, and every blocker it
names is `done`; everything else is `waiting` with the blockers named as written.
The claim is the decision, not the poll: `next --claim` and `claim` take the same
lock, and a row taken in between is refused rather than worked twice. A writer
can append to an `@creadev.org/event` journal (`--journal`) so a reader that was
down resumes from a sequence number instead of guessing.

## Validation

Structural, per file: the heading matches the file name, the header is exactly
the columns in the order of that file's shape, the separator exists, every row
has as many cells as its header, the id parses, the id's lane matches the file,
the status is one of the five, dates are real `YYYY-MM-DD` days, links are refs,
and `blocked_by` holds keys.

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
