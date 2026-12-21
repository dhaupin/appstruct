# PRD — @creadev.org/sandbox

Status: 0.3.1 · 2026-12-21 · lane `SANDBOX`
Parent: [prd-appstruct.md](../../labs/prd-appstruct.md) · Tasks: [SANDBOX.md](../../labs/tasks/SANDBOX.md)

## What it is for

Concurrency and quota gating around work: at most N in flight, so many reads and writes per window, counted separately.

It is a-la-carte: a project can install it without appstruct and without any
other component. It is not a meta-package and it does not know the others exist
beyond what it declares.

## Surface

`Sandbox`, `SandboxOptions`

7 test(s).

## Depends on

- `@creadev.org/qos`

## What it refuses to do

- Process isolation — it gates, it does not contain. Untrusted code belongs in a sidecar.
- Real quotas across restarts.
- Enforcing a lock: `requireLock` is accepted and ignored.

## Open work

- **enforce or remove `requireLock`** — It is stored and never read. A documented option that does nothing is worse than no option.
- **decide whether a failed operation spends quota** — It does today, because the counter increments before the call.

## Contract

The component contract in [prd-appstruct.md §4](../../labs/prd-appstruct.md)
applies: standalone, declared siblings, clean tarball, dated receipt, tests that
can fail, and a repo's worth of docs. No import of appstruct, ever.
