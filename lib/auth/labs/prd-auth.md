# PRD — @creadev.org/auth

Status: 0.3.2 · 2026-12-21 · lane `AUTH`
Parent: [prd-appstruct.md](../../labs/prd-appstruct.md) · Tasks: [AUTH.md](../../labs/tasks/AUTH.md)

## What it is for

Sessions and tokens: issue, verify, expire. Small enough to read in one sitting, which is the point for anything holding a credential.

It is a-la-carte: a project can install it without appstruct and without any
other component. It is not a meta-package and it does not know the others exist
beyond what it declares.

## Surface

`Auth`, `AuthOptions`, `AuthSession`, `createAuth`, `createSession`, `validateSession`, `validateToken`

6 test(s).

## Depends on

- none

## What it refuses to do

- Password storage or hashing policy — that is `encrypt`.
- A user database.
- Transport security — that is the caller's TLS.

## Open work

- **test expiry and token validation** — Two assertions today; the expiry path is untested.
- **document the token format** — Nothing states whether a token is opaque or self-describing, which decides whether it can be verified without state.

## Contract

The component contract in [prd-appstruct.md §4](../../labs/prd-appstruct.md)
applies: standalone, declared siblings, clean tarball, dated receipt, tests that
can fail, and a repo's worth of docs. No import of appstruct, ever.
