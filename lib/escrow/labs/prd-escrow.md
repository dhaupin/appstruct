# PRD — @creadev.org/escrow

Status: 0.3.3 · 2026-12-21 · lane `ESCROW`
Parent: [prd-appstruct.md](../../labs/prd-appstruct.md) · Tasks: [ESCROW.md](../../labs/tasks/ESCROW.md)

## What it is for

Budgets, holds, approvals and quota windows in front of an operation, plus a circuit breaker per service. `execute` refuses before it runs.

It is a-la-carte: a project can install it without appstruct and without any
other component. It is not a meta-package and it does not know the others exist
beyond what it declares.

## Surface

`Escrow`, `EscrowOptions`, `ExecuteContext`, `HoldCondition`

3 test(s).

## Depends on

- `@creadev.org/qos`

## What it refuses to do

- Billing or real money.
- Persisting a budget across restarts.
- Deciding who may approve — it records the approval, it does not authorise it.

## Open work

- **test the budget, hold and quota paths** — Three assertions; `execute` is the interesting one and is barely covered.
- **decide what `execute` does when the operation fails** — It trips the circuit through a floating promise; whether that is enough is untested.

## Contract

The component contract in [prd-appstruct.md §4](../../labs/prd-appstruct.md)
applies: standalone, declared siblings, clean tarball, dated receipt, tests that
can fail, and a repo's worth of docs. No import of appstruct, ever.
