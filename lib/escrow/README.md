# @creadev.org/escrow

> Budgets, holds, approvals and quota windows in front of an operation.

[Creadev](https://creadev.org) · [appstruct](https://appstruct.creadev.org) · [docs](https://docs.creadev.org/appstruct/escrow/) · [npm](https://www.npmjs.com/package/@creadev.org/escrow) · [source](https://github.com/dhaupin/appstruct/tree/main/lib/escrow)

[![npm](https://img.shields.io/npm/v/@creadev.org/escrow)](https://www.npmjs.com/package/@creadev.org/escrow)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

## Install

```bash
npm install @creadev.org/escrow
```

## Usage

```typescript
import { Escrow } from '@creadev.org/escrow';

const escrow = new Escrow({ defaultBudget: 1000 });

await escrow.execute(
  { agentId: 'agent-1', operation: 'read', cost: 1 },
  async () => doWork(),
);
```

`execute` refuses before running when the budget, the quota window, the
approval list or the circuit says no.

## API

| Member | Description |
|---|---|
| `new Escrow(options?)` | Budgets, holds, approval list, quota window, circuit thresholds |
| `getBudget(agentId)`, `setBudget(agentId, amount)` | Per-agent budget |
| `canSpend(agentId, amount)`, `spend(agentId, amount)` | Budget accounting |
| `hold(id, condition)`, `releaseHold(id)`, `isHeld(id)` | Holds |
| `requestApproval(op, reason)`, `approve(id)`, `isApproved(id)` | Approvals |
| `canUseQuota(key)`, `useQuota(key, amount?)` | Quota window |
| `beforeExecute(ctx)` | `{ allowed, reason? }` |
| `execute(ctx, fn)` | The checks, then `fn`; spends, and trips the circuit on failure |
| `isOpen(service)`, `getStatus()` | Circuit and counters |

## License

MIT
