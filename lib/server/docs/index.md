---
permalink: /
layout: default
title: creadev-server docs
description: A route table and a middleware set with no socket behind it - createServer builds the app, and listen() only logs where it would have listened.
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
app.use(cors()).use(json()).use(helmet()).use(rateLimit({ max: 100 }));
app.get('/health', () => ({ ok: true }));
await app.listen();   // logs the address, opens nothing
```

| Piece | State |
| --- | --- |
| `Router` - `get`, `post`, `put`, `delete`, pattern matching | real, and testable without a socket |
| `parseQuery(url)`, `parseParams(path, pattern)` | real |
| `cors()`, `json()`, `helmet()`, `rateLimit()` | middleware functions, applied in `use()` order |
| the transport | **not written** |

So the useful thing today is the route table: you can build the app, add
middleware, and assert on routing and on the middleware chain without a listening
socket. Use a real HTTP framework to serve it.

## The middleware

`cors()` and `rateLimit()` in this package are not the hardened versions: the
allowlist and origin handling live in [`@creadev.org/security`](/security/), and
the throttle lives in [`@creadev.org/qos`](/qos/). When the transport lands, wire
those in rather than growing a second set here.
