# PRD — @creadev.org/server

Status: 0.4.0 · 2026-12-21 · lane `SERVER`
Parent: [prd-appstruct.md](../../labs/prd-appstruct.md) · Tasks: [SERVER.md](../../labs/tasks/SERVER.md)

## What it is for

A router, a middleware set and a route table. Today it is the routing half only: `listen()` logs an address and opens no port.

It is a-la-carte: a project can install it without appstruct and without any
other component. It is not a meta-package and it does not know the others exist
beyond what it declares.

## Surface

`Handler`, `HandlerContext`, `Middleware`, `Request`, `Response`, `RouteMatch`, `Router`, `ServerOptions`, `cors`, `createServer`, `helmet`, `json`, `matchPath`, `parseParams`, `parseQuery`, `rateLimit`

19 test(s).

## Depends on

- none

## What it refuses to do

- Being a framework — no templating, no ORM, no opinions about handlers.
- Opening a socket until the transport lands.
- TLS termination.

## Open work

- **give `listen()` a transport or rename the package** — `createServer` returns a route table; nothing serves. Either Node's `http` behind the same surface, or the docs stop saying server.
- **test router matching** — Two assertions; path parameters and method matching are the contract.

## Contract

The component contract in [prd-appstruct.md §4](../../labs/prd-appstruct.md)
applies: standalone, declared siblings, clean tarball, dated receipt, tests that
can fail, and a repo's worth of docs. No import of appstruct, ever.
