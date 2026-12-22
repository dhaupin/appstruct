# PRD — @creadev.org/api

Status: 0.4.0 · 2026-12-21 · lane `API`
Parent: [prd-appstruct.md](../../labs/prd-appstruct.md) · Tasks: [API.md](../../labs/tasks/API.md)

## What it is for

A thin client over `fetch`: one base URL, one timeout, five verbs, and a result object instead of a throw. The retry policy is `qos`'s `withRetry`, the abort is `qos`'s `fetchWithTimeout`, and `Retry-After` replaces the backoff when the server sends one.

It is a-la-carte: a project can install it without appstruct and without any
other component. It is not a meta-package and it does not know the others exist
beyond what it declares.

## Surface

`ApiClient`, `ApiOptions`, `ApiRequest`, `ApiResponse`, `createApi`, `del`, `get`, `parseRetryAfter`, `post`, `put`

12 test(s).

## Depends on

- `@creadev.org/qos`

## What it refuses to do

- Writing its own backoff — that is `qos`.
- A host allowlist — that is `network`.
- Routing or serving — that is `server`.
- Retrying an answer: a 404 is final, and only a 5xx or a 429 is worth another attempt.

## Open work

- **decide whether it should call `network` instead of `fetch`** — It bypasses the allowlist today, so `api` and `network` disagree about which hosts are reachable.
- **decide whether a retried write needs an idempotency key** — A retried `POST` is a second write. The client documents the hazard and adds no key; generating one per logical request would make the retry safe by default.

## Contract

The component contract in [prd-appstruct.md §4](../../labs/prd-appstruct.md)
applies: standalone, declared siblings, clean tarball, dated receipt, tests that
can fail, and a repo's worth of docs. No import of appstruct, ever.
