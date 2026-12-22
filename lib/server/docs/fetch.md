---
permalink: fetch/
layout: default
title: Fetch transport
description: createFetchHandler turns the route table into the (request, env, ctx) handler that Workers, Pages Functions, Bun and Deno call.
nav_order: 2
---

# Fetch transport

`createFetchHandler` is the transport: it maps a Web `Request` to the route table
and returns a Web `Response`. That is the signature every runtime without a socket
calls, which is why `listen()` never had to become one.

```typescript
import { createServer } from '@creadev.org/server';
import { createFetchHandler } from '@creadev.org/server/fetch';

const app = createServer();
app.get('/health', () => ({ status: 200, body: { ok: true }, headers: {} }));
app.post('/echo', (req) => ({ status: 201, body: { received: req.body }, headers: {} }));
app.get('/items/:id', (req) => ({ status: 200, body: { id: req.params.id }, headers: {} }));

export const fetch = createFetchHandler(app);
```

`createServer()` and a bare `new Router()` both work, because the transport only
needs `match()` and `allowedMethods()`.

## What it answers

| Situation | Response |
| --- | --- |
| a route matches | the handler's response, converted |
| the path exists, the method does not | `405` with `Allow` |
| no route matches | `404` with `{ "error": "Not found" }` |
| `OPTIONS` on a known path | `204` preflight, handler not called |
| `OPTIONS` on an unknown path | `404` |
| a JSON body that will not parse | `400` with `{ "error": "Invalid JSON" }` |
| a handler that throws | `500` with a fixed body, no message or stack |

A 404 is a response, never a thrown stack, and a handler's exception is a bug in
the app: the caller is told nothing about it.

## The request a handler sees

```typescript
{
  method, url, path, headers,
  body,                 // parsed JSON, a string for other content types, null when empty
  query,                // the search params, decoded
  params,               // captured `:segments`
}
```

The second argument is the context: `{ env, ctx }`, passed through untouched. A
Cloudflare Worker's bindings arrive as `env`, its `waitUntil` as `ctx`.

## Mounting under a prefix

Pages Functions mount at `/api`. `basePath` strips it before matching, so a route
written as `/health` answers `/api/health`:

```typescript
export const fetch = createFetchHandler(app, { basePath: '/api' });
```

## Origin policy is not here

The preflight sends `Allow`, and `Access-Control-Allow-Methods` and
`Access-Control-Allow-Headers` only when the request carries
`Access-Control-Request-Method`. It never sends `Access-Control-Allow-Origin`,
because "who may read this response" is a decision for
[`@creadev.org/security`](/security/), which owns the origin allowlist. Compose
the two rather than letting a transport invent an origin rule.

The same split applies to rate limits and auth: `rateLimit()` here is the simple
in-process window, and the shared limiter lives in [`@creadev.org/qos`](/qos/).

## A Pages Functions example

```typescript
// functions/api/[[path]].ts
import { createServer } from '@creadev.org/server';
import { createFetchHandler } from '@creadev.org/server/fetch';

const app = createServer();
app.get('/health', () => ({ status: 200, body: { ok: true }, headers: {} }));

export const onRequest = createFetchHandler(app, { basePath: '/api' });
```

The route table is built once per isolate, and the transport is stateless
between requests.
