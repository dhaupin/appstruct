# PRD — @creadev.org/runtime

Status: 0.3.1 · 2026-12-21 · lane `RUNTIME`
Parent: [prd-appstruct.md](../../labs/prd-appstruct.md) · Tasks: [RUNTIME.md](../../labs/tasks/RUNTIME.md)

## What it is for

The init/think/act/state loop: a component that can be told what to do, with a status surface and a refusal to act before init.

It is a-la-carte: a project can install it without appstruct and without any
other component. It is not a meta-package and it does not know the others exist
beyond what it declares.

## Surface

`act`, `getStatus`, `init`, `isInitialized`, `state`, `think`

4 test(s).

## Depends on

- `@creadev.org/sandbox`

## What it refuses to do

- Calling a model — `think` is a seam, not a provider.
- Owning a sandbox: it takes one.
- Persisting state.

## Open work

- **decide what `think` is for** — It returns a value shaped like a decision but calls nothing. Either it becomes a seam with a documented contract or it goes.
- **test the state transitions** — Four assertions; the init-then-act path is covered, the failure paths are not.

## Contract

The component contract in [prd-appstruct.md §4](../../labs/prd-appstruct.md)
applies: standalone, declared siblings, clean tarball, dated receipt, tests that
can fail, and a repo's worth of docs. No import of appstruct, ever.
