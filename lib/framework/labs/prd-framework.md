# PRD — @creadev.org/framework

Status: 0.3.1 · 2026-12-20 · lane `FRAMEWORK`
Parent: [prd-appstruct.md](../../labs/prd-appstruct.md) · Tasks: [TASKS.md](./TASKS.md)

## What it is for

The whole family behind one import, one namespace per package. It carries no logic: behaviour belongs to the component that owns it.

It is a-la-carte: a project can install it without appstruct and without any
other component. It is not a meta-package and it does not know the others exist
beyond what it declares.

## Surface

(namespaced re-exports)

3 test(s).

## Depends on

- `@creadev.org/api`
- `@creadev.org/auth`
- `@creadev.org/cache`
- `@creadev.org/config`
- `@creadev.org/encrypt`
- `@creadev.org/escrow`
- `@creadev.org/event`
- `@creadev.org/lock`
- `@creadev.org/network`
- `@creadev.org/qos`
- `@creadev.org/runtime`
- `@creadev.org/sandbox`
- `@creadev.org/security`
- `@creadev.org/server`
- `@creadev.org/storage`

## What it refuses to do

- Flattening the family into one namespace — five names collide and the flat surface could not compile.
- Holding state.
- Being a dependency of any component.

## Open work

- **decide whether this package survives** — A schema does what this does, with config. See T008-CORE in the root table.
- **document the collision set** — `get`, `getStatus`, `withRetry`, `withTimeout`, `CircuitBreaker` — the reason namespacing exists.

## Contract

The component contract in [prd-appstruct.md §4](../../labs/prd-appstruct.md)
applies: standalone, declared siblings, clean tarball, dated receipt, tests that
can fail, and a repo's worth of docs. No import of appstruct, ever.
