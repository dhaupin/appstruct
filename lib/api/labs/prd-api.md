# PRD — @creadev.org/api

Status: 0.3.6 · 2026-12-21 · lane `API`
Parent: [prd-appstruct.md](../../labs/prd-appstruct.md) · Tasks: [API.md](../../labs/tasks/API.md)

## What it is for

A thin client over `fetch`: one base URL, one timeout, four verbs. It exists so a caller does not hand-roll request options in every module.

It is a-la-carte: a project can install it without appstruct and without any
other component. It is not a meta-package and it does not know the others exist
beyond what it declares.

## Surface

`ApiClient`, `ApiOptions`, `ApiRequest`, `ApiResponse`, `createApi`, `del`, `get`, `post`, `put`

7 test(s).

## Depends on

- none

## What it refuses to do

- Retries and backoff — that is `qos`.
- A host allowlist — that is `network`.
- Routing or serving — that is `server`.

## Open work

- **cover the error paths** — Non-2xx, network failure, timeout. Six assertions over nine exports is thin.
- **decide whether it should call `network` instead of `fetch`** — It bypasses the allowlist today, so `api` and `network` disagree about which hosts are reachable.

## Contract

The component contract in [prd-appstruct.md §4](../../labs/prd-appstruct.md)
applies: standalone, declared siblings, clean tarball, dated receipt, tests that
can fail, and a repo's worth of docs. No import of appstruct, ever.
