---
permalink: /
layout: default
title: creadev-server docs
description: A route table, a middleware set, and a Web Fetch transport - the shape Workers, Pages Functions, Bun and Deno call.
nav_order: 1
---

# creadev-server docs

`@creadev.org/server` is a router and a small middleware set. It does not open a
port: `createServer` builds a route table, and `listen()` logs the address and
returns `{ host, port }` without binding anything.

```bash
npm install @creadev.org/server
```

The [README](https://github.com/dhaupin/appstruct/tree/main/lib/server#readme)
carries the member list. This page states the boundary plainly, because a server
package that does not serve is the kind of thing someone finds out in production.

## What exists

```typescript
const app = createServer({ port: 3456 });
app.use(cors({ origin: 'https://app.example' })).use(json()).use(helmet());
app.use(rateLimit({ maxRequests: 100, windowMs: 60_000 }));
app.get('/health', () => ({ ok: true }));
await app.listen();   // logs the address, opens nothing
```

| Piece | State |
| --- | --- |
| `Router` - `get`, `post`, `put`, `delete`, pattern matching | real, and testable without a socket |
| `parseQuery(url)`, `parseParams(path, pattern)` | real |
| `cors()`, `json()`, `helmet()`, `rateLimit()` | middleware functions, applied in `use()` order, on `security`'s implementations |
| the transport | `@creadev.org/server/fetch`, see [Fetch](/server/fetch/) |

`listen()` still opens nothing: it is a no-op that logs, and it stays that way.
The transport is the Web Fetch shape, because that is what every runtime without
a socket calls - Workers, Pages Functions, Bun, Deno.

```typescript
import { createFetchHandler } from '@creadev.org/server/fetch';

const app = createServer();
app.get('/health', () => ({ status: 200, body: { ok: true }, headers: {} }));

export const fetch = createFetchHandler(app);
```

If you want a socket, put this package behind one. It does not want to own one.

## The middleware

These are thin, on purpose, because the decisions live in
[`@creadev.org/security`](/security/) and this package must not own a second
copy of them:

| Middleware | Where the decision lives |
| --- | --- |
| `cors({ origin })` | `security`'s `buildCorsHeaders`: an exact-match allowlist, `Vary: Origin`, and no header at all for an origin that is not on the list |
| `helmet()` | `security`'s `getSecurityHeaders()` and `getCsp()`: the CSP is there, and `X-XSS-Protection` is not |
| `rateLimit({ maxRequests, windowMs })` | `security`'s `RateLimiter`: one window per key, with `retryAfter` on the refusal |

Two defaults are worth knowing:

- `cors()` with no options still answers `*`, because that is what it answered
  before it had an allowlist. Pass `origin` and a request from anywhere else gets
  no CORS header.
- `rateLimit()` counts per client IP, and only trusts `CF-Connecting-IP` unless
  you name the headers your proxy sets (`clientIpHeaders`). `X-Forwarded-For` is
  client-controlled, and a limiter keyed on a header the client writes has no
  limit at all. With no trusted header it counts per path.

`json()` stays here: parsing a body is transport work, not a security decision.
