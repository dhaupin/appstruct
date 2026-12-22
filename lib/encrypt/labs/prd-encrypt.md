# PRD — @creadev.org/encrypt

Status: 0.4.2 · 2026-12-21 · lane `ENCRYPT`
Parent: [prd-appstruct.md](../../labs/prd-appstruct.md) · Tasks: [ENCRYPT.md](../../labs/tasks/ENCRYPT.md)

## What it is for

Hashing and symmetric ciphers behind one API, so callers do not choose a primitive per call site.

It is a-la-carte: a project can install it without appstruct and without any
other component. It is not a meta-package and it does not know the others exist
beyond what it declares.

## Surface

`DEFAULT_ITERATIONS`, `decrypt`, `encrypt`, `fromBase64Url`, `generateId`, `generateKey`, `generateShortId`, `generateSignKey`, `generateToken`, `hash`, `inspectEnvelope`, `nonceUsage`, `open`, `seal`, `setNonceBudget`, `sign`, `toBase64Url`, `verify`

21 test(s).

## Depends on

- none

## What it refuses to do

- Key management — keys are passed in, never stored.
- Asymmetric identity or certificates.
- Custom constructions.

## Open work

- **test round-trip and hash vectors** — Two assertions over ten exports.
- **state which primitives back it** — WebCrypto and `node:crypto` differ; the README should say which is used and what happens where it is missing.

## Contract

The component contract in [prd-appstruct.md §4](../../labs/prd-appstruct.md)
applies: standalone, declared siblings, clean tarball, dated receipt, tests that
can fail, and a repo's worth of docs. No import of appstruct, ever.
