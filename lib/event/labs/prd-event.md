# PRD — @creadev.org/event

Status: 0.4.0 · 2026-12-21 · lane `EVENT`
Parent: [prd-appstruct.md](../../labs/prd-appstruct.md) · Tasks: [EVENT.md](../../labs/tasks/EVENT.md)

## What it is for

An emitter, a queue and pub/sub in one place, so components can talk without importing each other.

It is a-la-carte: a project can install it without appstruct and without any
other component. It is not a meta-package and it does not know the others exist
beyond what it declares.

## Surface

`EventEmitter`, `EventHandler`, `EventOptions`, `JournalCorruptError`, `PubSub`, `Queue`, `QueueJob`, `createEvent`, `createJournal`, `createPubSub`, `createQueue`

12 test(s).

## Depends on

- none

## What it refuses to do

- Persistence — the queue is in memory.
- Delivery guarantees across processes.
- Replacing a message broker.

## Open work

- **test queue ordering and fan-out** — Two assertions; ordering and multiple subscribers are the contract.

## Contract

The component contract in [prd-appstruct.md §4](../../labs/prd-appstruct.md)
applies: standalone, declared siblings, clean tarball, dated receipt, tests that
can fail, and a repo's worth of docs. No import of appstruct, ever.
