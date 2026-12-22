# @creadev.org/server

> A router, a middleware set and a route table.

[Creadev](https://creadev.org) · [appstruct](https://appstruct.creadev.org) · [docs](https://docs.creadev.org/appstruct/server/) · [npm](https://www.npmjs.com/package/@creadev.org/server) · [source](https://github.com/dhaupin/appstruct/tree/main/lib/server)

[![npm](https://img.shields.io/npm/v/@creadev.org/server)](https://www.npmjs.com/package/@creadev.org/server)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

## Install

```bash
npm install @creadev.org/server
```

## Usage

```typescript
import { createServer, cors, json, rateLimit } from '@creadev.org/server';

const app = createServer({ port: 3456 });
app.use(cors()).use(json()).use(rateLimit({ max: 100 }));
app.get('/health', () => ({ ok: true }));
await app.listen();
```

`createServer` builds a route table, not a socket: `listen()` logs the address
and returns `{ host, port }` without opening a port. The transport is
`@creadev.org/server/fetch`, which maps a Web `Request` to the table and returns
a Web `Response` - the shape Workers, Pages Functions, Bun and Deno call:

```typescript
import { createFetchHandler } from '@creadev.org/server/fetch';

export const fetch = createFetchHandler(app, { basePath: '/api' });
```

## API

| Member | Description |
|---|---|
| `createServer(options?)` | `{ port = 3456, host = '0.0.0.0' }`; returns `{ router, use, get, post, put, delete, listen }` |
| `Router` | The routing table underneath |
| `cors()`, `json()`, `helmet()`, `rateLimit(options?)` | Middleware |
| `parseQuery(url)`, `parseParams(path, pattern)` | URL helpers |

## License

MIT
