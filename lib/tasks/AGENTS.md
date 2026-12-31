# AGENTS.md — @creadev.org/tasks

> Canonical guide for agents working in this package. Part of
> [appstruct](https://appstruct.creadev.org); the root [AGENTS.md](../../AGENTS.md) still applies.

## TL;DR

1. This package owns the task format. Every repo that uses `labs/tasks/` follows
   what is here, so a change to the columns or the statuses is a breaking change
   for all of them - bump accordingly and migrate.
2. Build and test from the repo root: `npm run build:lib`, then
   `npx vitest run lib/tasks`.
3. `bin/appstruct.js` imports `dist/` when it exists. Do not move the entry point.
4. Public surface is `src/index.ts` only; `src/cli.ts` is the binary. `nextTasks`
   is exported for an orchestrator (assistant's `runner.next()` is the first
   caller): the queue rule lives here once, and a second copy in a runner is the
   bug this package exists to prevent.
5. Every rule gets a test with the failure it prevents, not only a happy path.

## Layout

```
src/key.ts       the key format, families, minting, parsing
src/store.ts     the lane file codec (parse, format, v1/v2 shapes)
src/validate.ts  the rules no single file can see (duplicates, collisions, links)
src/mutate.ts    add, claim, release, update, log - the row writes, pure
src/next.ts      nextTasks: what can start now, and what is waiting
src/read.ts      the only file that touches a filesystem
src/reserved.ts  the allocation ledger (mint writes it, add releases it)
src/migrate.ts   TASKS.md -> lane files
src/export.ts    tresridge records; src/records.ts memstruct records
src/day.ts       the UTC day a row is filed under
src/cli.ts       the binary; every command and the lock
```

## Invariants worth defending

- **One lane, one file.** A lane split across two files is a duplicate key the
  check cannot see. Component-level task tables are folded into the root store
  for exactly this reason.
- **Statuses are five.** `blocked` exists so that a stalled task is not silently
  a `todo` with a comment; `cancelled` is a tombstone that keeps its key and
  counts apart from `done`, so abandonment is not completion. Adding another
  means every parser in every repo changes; a note belongs in the log.
- **The note column is gone.** Free text in a table row is what made every branch
  conflict. Notes go to `log/<date>.md`, which only ever grows.
- **Parsing is strict.** A wrong column, a short key, a bad date is a problem
  with a line number, never a guess. A header nobody recognises is an error that
  names both shapes the codec reads, so one stray file does not hide a store.
- **A write with nowhere to land is refused.** `--blocked-by` needs the v2
  column; on a v1 file it refuses and names `upgrade --to v2` rather than
  printing a row carrying a blocker the file will not keep.

## Where the tasks live

`labs/tasks/` in the repo root, not per package. This package does not get a lane
of its own: its work is repo-level, so its rows are in `CORE`,
[`labs/tasks/CORE.md`](../../labs/tasks/CORE.md), next to the release lanes and
the manager itself. `labs/tasks/components.json` records that mapping so the
doc contract can check it.

The formats and rules here are the ones the family uses, which means this package
is edited by the same CLI it ships: dogfood it, do not hand-edit a row.
