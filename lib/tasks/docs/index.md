---
permalink: /
layout: default
title: creadev-tasks docs
description: A task store that is a directory - one file per lane, a dated log, keys minted at allocation, and a validator that catches what one file cannot show.
nav_order: 1
---

# creadev-tasks docs

`@creadev.org/tasks` is a task store with no service behind it. The store is a
directory in the repo, the rules are checked by a command, and every file in it
is one a person would have written anyway.

```bash
npm install @creadev.org/tasks
npx creadev-tasks check labs/tasks
```

The [README](https://github.com/dhaupin/appstruct/tree/main/lib/tasks#readme)
carries the full command list and the adoption path for a repo that already has a
`TASKS.md`. This page carries the layout and the reason for it.

## The store

```text
labs/tasks/
  README.md            generated index; do not edit
  CORE.md              one file per lane, one table per file
  PAY.md
  log/2026-12-21.md    dated session notes; append-only
```

One table in one file is edited by every branch that ships anything, so every
branch conflicts on the same lines. One file per lane means an agent working on
`PAY` never touches `CORE`'s diff, and a dated log means two sessions on
different days never touch the same file at all. The conflict is designed out
rather than resolved.

## The lane file

```md
# PAY

| id | title | status | owner | updated | links |
| --- | --- | --- | --- | --- | --- |
| T052-PAY-EJ2DK | a provider-agnostic payment rail | in progress | openhands | 2026-12-21 | appstruct#25 |
```

| Field | Rule |
| --- | --- |
| `id` | `T<token>-<LANE>-<nonce>`; the token is a serial **number** or a diff **slot**, the lane namespaces it, the nonce is minted at allocation so two people cannot pick the same key in parallel |
| `status` | `todo`, `in progress`, `blocked`, `done` - nothing else, and `blocked` is a state rather than a note |
| `owner`, `updated`, `links` | optional; `-` when absent; links are refs like `#25`, `vant#809`, `dhaupin/appstruct#26` |
| `updated` in particular | a day in the row's own zone, taken from a timestruct stamp (`parseStamp(wall).date`), never the UTC day a `toISOString()` slice would give |

The column order is checked. A parser that guesses turns a misplaced pipe into a
silently wrong status, and a wrong status is the one thing this file exists to get
right. Rows are sorted by task number, so a diff shows an addition where it
happened rather than a rewrite.

## Two id families

The store mints one of two key shapes. `labs/tasks/tasks.config.json` says which;
absence means `serial`, so a repo that never writes the file behaves exactly as
it did before diff mode existed.

```json
{ "id": { "mode": "diff", "epoch": "2026-01-01" } }
```

**Serial** - `T052-PAY-EJ2DK`. The number is a global counter, minted as
`highest + 1`. It orders every task in one sequence, and it costs coordination:
two agents in different clones compute the same `highest + 1`, the collision
surfaces at merge, and the only cure is renumbering - which breaks every report
that cited the old key, because a report naming a key no lane file lists is a
broken trail. One agent, one clone: nothing better. Many agents: unusable.

**Diff** - `T0FW24-PAY-K7Q3R`. The slot is five base32 characters of minutes
since the epoch, so two agents minting in the same minute get different keys
without talking to each other. Nothing is read from the store except to refuse a
repeat, so there is nothing to renumber after a merge. 32^5 minutes is about 64
years past the epoch; the mint refuses a clock before the epoch, one past the
horizon, and a slot that would encode as digits only (the first ten minutes,
which would read as a serial number).

The slot is an **allocation bucket, not a timeline**. Two agents' clocks disagree
- that is the normal case, not the failure case - so a slot says "these keys were
minted around the same time", and nothing about when work happened. Ordering is
logical: serial keys first, then diff keys by slot, then by nonce. Within one
slot the order is arbitrary on purpose; two keys minted in the same minute are
peers, and a tiebreak would be inventing a fact. Time belongs in the record, not
in the id.

Both families are legal forever, in one lane file or one row apart. A store that
switches to diff keeps its serial rows: they read as history, and renumbering
would trade a cosmetic uniformity for a broken trail.

```bash
creadev-tasks mint --lane PAY -n 2     # mints in the configured family
creadev-tasks mint --lane PAY --mode serial
creadev-tasks show T0FW2               # one answer, or an error naming the matches
```

## What the validator catches

`creadev-tasks check` names every problem with a file and a line, and it catches
what a careful read of one file cannot: a duplicate key, one serial number claimed
twice (across one lane or two - a slot is not a claim, so two diff keys may share
one), a report citing a task nobody allocated, a key filed under the wrong lane, a
status outside the five - and `cancelled` counted apart from `done`, so an
abandoned row is not a shipped one.

It also holds the generated index against the rows, so a summary cannot outlive
the table it summarises - including a `cancelled` column, which appears only once
a lane has one. `fmt` repairs what a rewrite can fix - row order, the
index - and refuses what it cannot.

## Driving it from another program

`creadev-tasks next` answers the question an orchestrator has: what can start
now. A row is claimable when it is `todo`, unowned, and every blocker it names is
`done`; `--json` returns the claimable rows and the ones still waiting, each with
the blockers it waits on. `next --claim runner-1` takes the first under the same
lock `claim` uses, so two runners polling at once cannot both take it, and
`release <KEY> --status todo` puts back a row whose run died.

The rule lives in the store, not in each runner. Two runners that each decide for
themselves what "ready" means will disagree about one row, and the row is worked
twice or never.

That rule is a function, so a program that already holds the board calls it
instead of shelling out:

```ts
import { nextTasks, readStore } from '@creadev.org/tasks'

const store = readStore({ dir: 'labs/tasks' })
const { claimable } = nextTasks(store.report.tasks, { lane: 'PAY' })
```

`claimable` is what can start now; `waiting` names each row that cannot and the
blockers it waits on. Claiming is a separate call and it is the decision, not the
poll: a row another process took in between is refused, so the queue is a view
rather than a reservation.

## Adopting it

A repo with an existing `TASKS.md` gets `creadev-tasks migrate <file> --out <dir>`,
which writes lane files and carries the notes columns into the dated log. The
[README](https://github.com/dhaupin/appstruct/tree/main/lib/tasks#readme) has the
worked example, including which lane owns which kind of work.
