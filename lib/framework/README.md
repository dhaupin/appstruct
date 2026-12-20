# @creadev.org/framework

> The whole family behind one import, one namespace per package.

[Creadev](https://creadev.org) · [appstruct](https://appstruct.creadev.org) · [docs](https://docs.creadev.org/appstruct/framework/) · [npm](https://www.npmjs.com/package/@creadev.org/framework) · [source](https://github.com/dhaupin/appstruct/tree/main/lib/framework)

[![npm](https://img.shields.io/npm/v/@creadev.org/framework)](https://www.npmjs.com/package/@creadev.org/framework)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

## Install

```bash
npm install @creadev.org/framework
```

## Usage

```typescript
import * as framework from '@creadev.org/framework';

await framework.runtime.init();
const cache = framework.cache.createCache<string>({ maxSize: 100 });
framework.security.sanitizePath('../../etc/passwd');
```

Every package is its own namespace. A flat re-export cannot exist: `get` is
exported by both `api` and `config`, `getStatus` by both `network` and
`runtime`, and `withRetry`, `withTimeout` and `CircuitBreaker` by both `network`
and `qos`. Namespacing is what makes one import possible.

The package has no logic of its own. Behaviour belongs in the component that
owns it; this only puts the family within reach.

## Includes

| Namespace | Package |
|---|---|
| `api` | HTTP client wrapper |
| `auth` | sessions, tokens |
| `cache` | LRU with TTL |
| `config` | environment config |
| `encrypt` | hashing, ciphers |
| `escrow` | budgets, holds, approvals |
| `event` | emitter, queue, pub/sub |
| `lock` | per-agent mutex |
| `network` | allowlisted fetch, latency, cache |
| `qos` | retry, timeout, bulkhead, circuit breaker |
| `runtime` | init, think, act, state |
| `sandbox` | concurrency and quota gating |
| `security` | sanitizers, firewall, rate limit, CORS |
| `server` | router and middleware |
| `storage` | brain, memory, islands |

## License

MIT
