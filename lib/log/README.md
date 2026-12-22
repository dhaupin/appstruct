# @creadev.org/log

> Structured logging that redacts before it writes.

[Creadev](https://creadev.org) · [appstruct](https://appstruct.creadev.org) · [docs](https://docs.creadev.org/appstruct/log/) · [npm](https://www.npmjs.com/package/@creadev.org/log) · [source](https://github.com/dhaupin/appstruct/tree/main/lib/log)

[![npm](https://img.shields.io/npm/v/@creadev.org/log)](https://www.npmjs.com/package/@creadev.org/log)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Creadev](https://img.shields.io/badge/Creadev-creadev.org-6f42c1)](https://creadev.org)

## Install

```bash
npm install @creadev.org/log
```

## Docs

Full contracts and failure semantics live at
[docs.creadev.org/appstruct/log](https://docs.creadev.org/appstruct/log/). The page
is also readable in the repo: [docs/index.md](./docs/index.md).

## Usage

```typescript
import { createLogger } from '@creadev.org/log';

const log = createLogger({ level: 'info' });

log.info('checkout', { userId: 'u_1', password: form.password });
// {"level":"info","time":1766000000000,"msg":"checkout","data":{"userId":"u_1","password":"[redacted]"}}

const request = log.child({ requestId });
request.error('payment failed', { orderId, error: err });
// {"level":"error",...,"bindings":{"requestId":"..."},"data":{"orderId":"..."},"err":{...}}
```

A password under a key is redacted by name; a token in a message or a URL is
redacted by shape. The sink receives the redacted entry, so a sink cannot leak
what it was never given.

## Why

The family rule is "never log secrets, tokens or usernames", and asking every
call site to remember is not enforcement. This package makes redaction the
default path, bounds the walk so a hostile object cannot become an outage, and
never throws from a log call.

## Refuses

A transport (a sink is a function), sampling, tracing, metrics, and human
formatting. One line per event, JSON, and shipping is the caller's job.

## Licence

MIT
