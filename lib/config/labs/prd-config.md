# PRD — @creadev.org/config

Status: 0.3.1 · 2026-12-21 · lane `CONFIG`
Parent: [prd-appstruct.md](../../labs/prd-appstruct.md) · Tasks: [CONFIG.md](../../labs/tasks/CONFIG.md)

## What it is for

Reads configuration from the environment once, with defaults and coercion, so no module parses `process.env` itself.

It is a-la-carte: a project can install it without appstruct and without any
other component. It is not a meta-package and it does not know the others exist
beyond what it declares.

## Surface

`Config`, `ConfigOptions`, `ConfigSource`, `createConfig`, `get`, `getDefault`, `has`, `set`

2 test(s).

## Depends on

- none

## What it refuses to do

- A config file format of its own — the environment is the source.
- Secret storage.
- Live reload.

## Open work

- **test precedence and coercion** — Two assertions. Defaults versus env, numbers versus strings.
- **document the precedence order** — It is implied by the code and stated nowhere.

## Contract

The component contract in [prd-appstruct.md §4](../../labs/prd-appstruct.md)
applies: standalone, declared siblings, clean tarball, dated receipt, tests that
can fail, and a repo's worth of docs. No import of appstruct, ever.
