# PRD — @creadev.org/auth

Status: 0.5.0 · 2026-12-21 · lane `AUTH`
Parent: [prd-appstruct.md](../../labs/prd-appstruct.md) · Tasks: [AUTH.md](../../labs/tasks/AUTH.md)

## What it is for

Sessions and tokens: issue, verify, expire, and survive a restart. Small enough to read in one sitting, which is the point for anything holding a credential. Deadlines are monotonic durations from `qos`; the wall clock is for display, and the one wall comparison - a restored session - goes through `qos`'s clock guard.

It is a-la-carte: a project can install it without appstruct and without any
other component. It is not a meta-package and it does not know the others exist
beyond what it declares.

## Surface

`Auth`, `AuthOptions`, `AuthSession`, `ClockUntrustedError`, `MonotonicClockUnavailableError`, `RestoreResult`, `SerializedSession`, `createAuth`, `createAuthClock`, `createAuthGuard`, `createSession`, `requireMonotonicClock`, `systemAuthClock`, `validateSession`, `validateToken`

24 test(s).

## Depends on

- `@creadev.org/qos`

## What it refuses to do

- Password storage or hashing policy — that is `encrypt`.
- A user database.
- Transport security — that is the caller's TLS.
- Storing the monotonic deadline in a serialized session: it is local to the process that armed it, so a restore recomputes one from the wall stamp - and refuses through a clock step rather than guessing.

## Open work

- **document the token format** — Nothing states whether a token is opaque or self-describing, which decides whether it can be verified without state.
- **decide whether a token is stored or hashed** — `exportSessions` carries raw bearer tokens because `validateToken` compares them. Storing a digest would make the dump less dangerous and the compare still constant-time.

## Contract

The component contract in [prd-appstruct.md §4](../../labs/prd-appstruct.md)
applies: standalone, declared siblings, clean tarball, dated receipt, tests that
can fail, and a repo's worth of docs. No import of appstruct, ever.
