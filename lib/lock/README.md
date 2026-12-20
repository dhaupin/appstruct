# @creadev.org/lock

> Lock - mutex, sync primitives

[![npm](https://img.shields.io/npm/v/@creadev.org/lock)](https://www.npmjs.com/package/@creadev.org/lock)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

## Install

```bash
npm install @creadev.org/lock
```

## Usage

```typescript
import { Lock } from '@creadev.org/lock';

const lock = new Lock({ defaultTimeoutMs: 60_000, maxAcquiresPerMinute: 10 });
const { success, token } = lock.acquire('agent-1');
if (success) lock.release('agent-1', token!);
```

`acquire` and `release` are methods, not module functions. A lock only means
something inside one process, so there is no global one to reach for.

## API

| Member | Description |
|---|---|
| `new Lock(options?)` | `{ defaultTimeoutMs = 3600000, maxAcquiresPerMinute = 10 }` |
| `acquire(agentId, timeoutMs?)` | `{ success, token?, reason? }`; refuses while held, honours the per-agent rate limit |
| `release(agentId, token)` | Only the holder's token releases it |
| `isLocked(agentId)` | Expiry-aware |
| `getLock(agentId)` | `{ token, agentId, acquired, expires }` or `null` |
| `forceRelease(agentId)`, `clear()` | Break a lock regardless of token |
| `getStatus()` | `{ locks, uptime }` |

## License

MIT
