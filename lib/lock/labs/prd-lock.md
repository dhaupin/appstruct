# PRD — @creadev.org/lock

Status: 0.5.0 · 2026-12-21 · lane `LOCK`
Parent: [prd-appstruct.md](../../labs/prd-appstruct.md) · Tasks: [LOCK.md](../../labs/tasks/LOCK.md)

## What it is for

A per-agent mutex with expiring tokens and a per-agent acquire rate limit, for the case where two agents must not do the same thing at once.

It is a-la-carte: a project can install it without appstruct and without any
other component. It is not a meta-package and it does not know the others exist
beyond what it declares.

## Surface

`AcquireResult`, `Lock`, `LockBusyError`, `LockOptions`, `LockToken`, `acquireFileLock`

19 test(s).

## Depends on

- `@creadev.org/qos`

## What it refuses to do

- Distributed locking — it is per process.
- Fairness or queueing: a refused acquire is refused, not parked.
- Persistence.

## Open work

- **test expiry, rate limit and token mismatch** — One assertion today. These three are the whole safety story.
- **document that it is not distributed** — The name invites the wrong assumption.

## Contract

The component contract in [prd-appstruct.md §4](../../labs/prd-appstruct.md)
applies: standalone, declared siblings, clean tarball, dated receipt, tests that
can fail, and a repo's worth of docs. No import of appstruct, ever.
