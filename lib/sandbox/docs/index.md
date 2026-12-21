---
permalink: /
layout: default
title: creadev-sandbox docs
description: A bulkhead and a read/write quota in front of an operation, so one agent cannot exhaust a shared dependency.
nav_order: 1
---

# creadev-sandbox docs

`@creadev.org/sandbox` wraps an operation in a bulkhead and a quota. It answers
one question: may this agent run one more read, or one more write, right now?

```bash
npm install @creadev.org/sandbox
```

The [README](https://github.com/dhaupin/appstruct/tree/main/lib/sandbox#readme)
carries the options and the members. This page carries the limits of the
guarantee.

## What it enforces

```typescript
const sandbox = new Sandbox({ maxConcurrent: 3, readQuota: 100, writeQuota: 50 });

const rows = await sandbox.read(async () => db.query(sql));
await sandbox.write(async () => db.insert(row));
```

| Option | Default | Effect |
| --- | --- | --- |
| `maxConcurrent` | 3 | how many operations this sandbox runs at once; the rest wait |
| `readQuota` | 100 | reads allowed before `read()` throws |
| `writeQuota` | 50 | writes allowed before `write()` throws |
| `agentId` | `'default'` | the label `getStatus()` reports |
| `requireLock` | `false` | accepted and stored, not enforced - it does nothing today |

Past the quota the call throws rather than queueing: a caller that can wait for a
slot is a caller that should have its own budget. `canRead()` and `canWrite()`
answer the same question without spending anything, `reset()` zeroes the counters,
and `getStatus()` reports the counts against the quotas.

## What it does not

The counters are per instance and live in memory, so two processes have two
budgets and a restart begins again at zero. It is a guard against one runaway
loop in one process, not a rate limit for a fleet; that is what
[`@creadev.org/qos`](/qos/) throttling and `@creadev.org/escrow` budgets are
for.

`requireLock` is the one option that does nothing. A caller that needs mutual
exclusion should hold a [`@creadev.org/lock`](/lock/) around the operation; the
sandbox will not take one for you.
