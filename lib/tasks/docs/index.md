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
| `id` | `T<number>-<LANE>-<nonce>`; the number orders work globally, the lane namespaces it, the nonce is minted at allocation so two people cannot pick the same key in parallel |
| `status` | `todo`, `in progress`, `blocked`, `done` - nothing else, and `blocked` is a state rather than a note |
| `owner`, `updated`, `links` | optional; `-` when absent; links are refs like `#25`, `vant#809`, `dhaupin/appstruct#26` |

The column order is checked. A parser that guesses turns a misplaced pipe into a
silently wrong status, and a wrong status is the one thing this file exists to get
right. Rows are sorted by task number, so a diff shows an addition where it
happened rather than a rewrite.

## What the validator catches

`creadev-tasks check` names every problem with a file and a line, and it catches
what a careful read of one file cannot: a duplicate key, one task number claimed
by two lanes, a report citing a task nobody allocated, a key filed under the wrong
lane, a status outside the four.

It also holds the generated index against the rows, so a summary cannot outlive
the table it summarises. `fmt` repairs what a rewrite can fix - row order, the
index - and refuses what it cannot.

## Adopting it

A repo with an existing `TASKS.md` gets `creadev-tasks migrate <file> --out <dir>`,
which writes lane files and carries the notes columns into the dated log. The
[README](https://github.com/dhaupin/appstruct/tree/main/lib/tasks#readme) has the
worked example, including which lane owns which kind of work.
