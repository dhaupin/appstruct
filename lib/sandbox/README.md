# @creadev.org/sandbox

> Concurrency and quota gating around work.

[Creadev](https://creadev.org) · [appstruct](https://appstruct.creadev.org) · [docs](https://docs.creadev.org/appstruct/sandbox/) · [npm](https://www.npmjs.com/package/@creadev.org/sandbox) · [source](https://github.com/dhaupin/appstruct/tree/main/lib/sandbox)

[![npm](https://img.shields.io/npm/v/@creadev.org/sandbox)](https://www.npmjs.com/package/@creadev.org/sandbox)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

## Install

```bash
npm install @creadev.org/sandbox
```

## Usage

```typescript
import { Sandbox } from '@creadev.org/sandbox';

const sandbox = new Sandbox({ maxConcurrent: 3, readQuota: 100, writeQuota: 50 });
const rows = await sandbox.read(async () => db.query(sql));
await sandbox.write(async () => db.insert(row));
```

## API

| Member | Description |
|---|---|
| `new Sandbox(options?)` | `{ maxConcurrent = 3, agentId = 'default', readQuota = 100, writeQuota = 50, requireLock = false }` |
| `read(fn)`, `write(fn)` | Run under the bulkhead, throw past the quota, return what `fn` returns |
| `canRead()`, `canWrite()` | Is quota left? |
| `reset()` | Zero the counters |
| `getStatus()` | `agentId`, counts, quotas, `maxConcurrent`, uptime |

`requireLock` is accepted and stored but not enforced; it does nothing today.

## License

MIT
