# PRD — @creadev.org/storage

Status: 0.3.3 · 2026-12-21 · lane `STORAGE`
Parent: [prd-appstruct.md](../../labs/prd-appstruct.md) · Tasks: [STORAGE.md](../../labs/tasks/STORAGE.md)

## What it is for

Named stores with brain/memory/islands semantics: get, set, list, scoped per island, in memory.

It is a-la-carte: a project can install it without appstruct and without any
other component. It is not a meta-package and it does not know the others exist
beyond what it declares.

## Surface

`Brain`, `Storage`, `StorageEntry`, `StorageOptions`, `createBrain`, `createStorage`

1 test(s).

## Depends on

- none

## What it refuses to do

- Persistence to disk — that is a database.
- Concurrency control beyond a map.
- Schema migration.

## Open work

- **test get/set/list and scoping** — One assertion. Island scoping is the only interesting part and is untested.

## Contract

The component contract in [prd-appstruct.md §4](../../labs/prd-appstruct.md)
applies: standalone, declared siblings, clean tarball, dated receipt, tests that
can fail, and a repo's worth of docs. No import of appstruct, ever.
