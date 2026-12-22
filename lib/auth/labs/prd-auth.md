# PRD — @creadev.org/auth

Status: 0.4.0 · 2026-12-21 · lane `AUTH`
Parent: [prd-appstruct.md](../../labs/prd-appstruct.md) · Tasks: [AUTH.md](../../labs/tasks/AUTH.md)

## What it is for

Sessions and tokens: issue, verify, expire. Small enough to read in one sitting, which is the point for anything holding a credential. Deadlines are measured on a monotonic clock; the wall clock is for display.

It is a-la-carte: a project can install it without appstruct and without any
other component. It is not a meta-package and it does not know the others exist
beyond what it declares.

## Surface

`Auth`, `AuthOptions`, `AuthSession`, `MonotonicClockUnavailableError`, `createAuth`, `createAuthClock`, `createSession`, `requireMonotonicClock`, `systemAuthClock`, `validateSession`, `validateToken`

18 test(s).

## Depends on

- none

## What it refuses to do

- Password storage or hashing policy — that is `encrypt`.
- A user database.
- Transport security — that is the caller's TLS.
- A dependency on `qos` for its clock guard: nothing here compares a wall stamp from outside the process, so the guard would have no call site. See the clock note in the repo AGENTS.md.

## Open work

- **document the token format** — Nothing states whether a token is opaque or self-describing, which decides whether it can be verified without state.
- **decide what a persisted session would need** — Restoring a session from a stored wall stamp is the case that needs `createClockGuard`; until then, deadlines are monotonic and local.

## Contract

The component contract in [prd-appstruct.md §4](../../labs/prd-appstruct.md)
applies: standalone, declared siblings, clean tarball, dated receipt, tests that
can fail, and a repo's worth of docs. No import of appstruct, ever.
