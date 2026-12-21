---
permalink: /
layout: default
title: creadev-escrow docs
description: Budgets, quota windows and a circuit in front of an operation, with the four checks in a fixed order - and an approval API that records rather than enforces.
nav_order: 1
---

# creadev-escrow docs

`@creadev.org/escrow` puts a budget, a quota window, an approval list and a
circuit breaker in front of an operation. `execute` runs the checks, then spends,
then calls your function.

```bash
npm install @creadev.org/escrow
```

The [README](https://github.com/dhaupin/appstruct/tree/main/lib/escrow#readme)
carries the member list. This page carries the order of the checks, what a
refusal costs, and one part of the surface that records rather than enforces.

## What `execute` does, in order

```typescript
await escrow.execute(
  { agentId: 'agent-1', operation: 'write', cost: 5, service: 'stripe' },
  async () => doWork(),
);
```

| Step | Refusal |
| --- | --- |
| 1. budget | `Insufficient budget` |
| 2. approval list | `Approval required for: <operation>` |
| 3. quota window | `Quota exceeded` |
| 4. circuit | `Circuit open for: <service>` |

A refusal throws before your function runs and before anything is spent. A pass
spends the budget and the quota **first**, then calls the function - so a function
that throws still costs, which is the point of a budget: it counts attempts, not
successes. A throw also counts against the service's circuit.

Defaults: budget 1000 per agent, quota 1000 per window of one hour, circuit opens
after 5 failures and closes after 60 s, and `delete`, `admin` and `write:critical`
are on the approval list. `cost` comes from `{ read: 1, write: 5, delete: 10,
admin: 50 }` unless the call passes its own.

## Approvals record, they do not gate

`requestApproval(op, reason)` returns an id, `approve(id)` marks it approved, and
`isApproved(id)` answers. `execute` never calls any of them: an operation on
`approvalRequired` is refused outright, so in the default configuration `delete`,
`admin` and `write:critical` cannot run through `execute` at all.

Approve-then-run is therefore the caller's loop: check `isApproved(id)` yourself,
and keep the operation off `approvalRequired` (or call `canSpend`/`spend` and
`canUseQuota`/`useQuota` directly) once the approval is in hand. Do not read the
refusal in step 2 as "waiting for an approval" - no approval will clear it.

## Two options that do nothing

`creditMode` and `holdTimeout` are accepted and never read. Budgets cannot go
negative, and a hold does not expire on its own - `releaseHold(id)` is the only
way out, so a hold that is never released stays forever.

## The rest

`getBudget`/`setBudget` and `canSpend`/`spend` for accounting,
`hold`/`releaseHold`/`isHeld` for holds (`maxHolds`, default 100),
`canUseQuota`/`useQuota` for the window, `isOpen(service)` and `getStatus()` for
the circuit and the counters. Everything is per instance and in memory: two
processes have two budgets.
