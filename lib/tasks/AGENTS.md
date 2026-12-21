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
4. Public surface is `src/index.ts` only; `src/cli.ts` is the binary.
5. Every rule gets a test with the failure it prevents, not only a happy path.

## Layout

```
src/key.ts       the key format, minting, parsing
src/store.ts     the lane file codec (parse, format)
src/validate.ts  the rules no single file can see (duplicates, collisions)
src/read.ts      the only file that touches a filesystem
src/migrate.ts   TASKS.md -> lane files
src/cli.ts       check, mint, index, migrate
```

## Invariants worth defending

- **One lane, one file.** A lane split across two files is a duplicate key the
  check cannot see. Component-level task tables are folded into the root store
  for exactly this reason.
- **Statuses are four.** `blocked` exists so that a stalled task is not silently
  a `todo` with a comment. Adding a fifth means every parser in every repo
  changes; a note belongs in the log.
- **The note column is gone.** Free text in a table row is what made every branch
  conflict. Notes go to `log/<date>.md`, which only ever grows.
- **Parsing is strict.** A wrong column, a short key, a bad date is a problem
  with a line number, never a guess.

## Where the tasks live

`labs/tasks/` in the repo root, not per package. This package does not get a lane
of its own: its work is repo-level, so its rows are in `CORE`,
[`labs/tasks/CORE.md`](../../labs/tasks/CORE.md), next to the release lanes and
the manager itself. `labs/tasks/components.json` records that mapping so the
doc contract can check it.

The formats and rules here are the ones the family uses, which means this package
is edited by the same CLI it ships: dogfood it, do not hand-edit a row.
