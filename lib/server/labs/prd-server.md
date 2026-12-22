# PRD — @creadev.org/server

Status: 0.5.0 · 2026-12-21 · lane `SERVER`
Parent: [prd-appstruct.md](../../labs/prd-appstruct.md) · Tasks: [SERVER.md](../../labs/tasks/SERVER.md)

## What it is for

A router, a middleware set and a route table. Today it is the routing half only: `listen()` logs an address and opens no port. The middleware are thin wrappers over `security`, which owns the allowlist, the CSP and the limiter.

It is a-la-carte: a project can install it without appstruct and without any
other component. It is not a meta-package and it does not know the others exist
beyond what it declares.

## Surface

`CorsMiddlewareOptions`, `Handler`, `HandlerContext`, `HelmetOptions`, `Middleware`, `RateLimitMiddlewareOptions`, `Request`, `Response`, `RouteMatch`, `Router`, `ServerOptions`, `cors`, `createServer`, `helmet`, `json`, `matchPath`, `parseParams`, `parseQuery`, `rateLimit`

32 test(s).

## Depends on

- `@creadev.org/security`

## What it refuses to do

- Being a framework — no templating, no ORM, no opinions about handlers.
- Opening a socket until the transport lands.
- TLS termination.
- Owning a second CORS allowlist, CSP or limiter: those are `security`'s, and a copy here would be the one that drifts.

## Open work

- **give `listen()` a transport or rename the package** — `createServer` returns a route table; nothing serves. Either Node's `http` behind the same surface, or the docs stop saying server.
- **test router matching** — Path parameters and method matching are the contract; the middleware now have behavioural tests, the router still has two.

## Contract

The component contract in [prd-appstruct.md §4](../../labs/prd-appstruct.md)
applies: standalone, declared siblings, clean tarball, dated receipt, tests that
can fail, and a repo's worth of docs. No import of appstruct, ever.
