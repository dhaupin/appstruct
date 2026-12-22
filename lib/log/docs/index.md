---
permalink: /
layout: default
title: creadev-log docs
description: Structured logging that redacts before it writes - secrets by key and by shape, bounded walks, and a log call that never throws.
nav_order: 1
---

# @creadev.org/log

Structured logging that redacts before it writes.

The family rule is "never log secrets, tokens or usernames". A rule nobody can
enforce is a wish, so this package makes redaction the default path: every
string, key and `Error` in an entry goes through it on the way out, and the sink
receives the redacted entry rather than a promise to redact later.

```bash
npm i @creadev.org/log
```

## Use

```typescript
import { createLogger } from '@creadev.org/log';

const log = createLogger({ level: 'info' });

log.info('checkout', { userId: 'u_1', password: form.password });
// {"level":"info","time":1766000000000,"msg":"checkout","data":{"userId":"u_1","password":"[redacted]"}}

const request = log.child({ requestId });
request.error('payment failed', { orderId, error: err });
// {"level":"error",...,"bindings":{"requestId":"..."},"data":{"orderId":"..."},"err":{"name":"Error","message":"...","stack":"..."}}
```

One entry is one JSON object: `level`, `time`, `msg`, and optionally `bindings`
(from `child`), `data` (from the call) and `err` (a serialised `Error`). Flat on
purpose - a collector that has to understand nested `fields` objects is a
collector that has to understand this package.

## What gets redacted

Two mechanisms, because secrets arrive two ways.

**By key.** The value is secret because of where it sits. Keys are normalised
(lowercased, punctuation dropped), so `password`, `PASSWORD`, `X-Api-Key`,
`api_key` and `apiKey` are one key. Two lists:

- exact: `authorization`, `cookie`, `session`, `apiKey`, `privateKey`,
  `credential`, `signature`, `cardNumber`, `cvc`, `ssn`, and more;
- stems, matched anywhere inside a key: `password`, `secret`, `token`, `apikey`,
  `privatekey`, `credential`, `authorization`, `bearer` - so `db_password`,
  `userToken` and `aws_secret_access_key` are caught.

**By shape.** The value is secret because of what it looks like, wherever it
sits: `Bearer`/`Basic` credentials, JWTs, GitHub (`ghp_`, `github_pat_`), Stripe
(`sk_live_`, `whsec_`), AWS access key ids, Slack (`xoxb-`), credentials in a URL
(`postgres://user:pass@host` keeps the shape and loses the secret), and sensitive
query parameters (`?token=`, `&api_key=`, `?sig=`).

`redact`, `redactString` and `isSecretKey` are exported, so a caller with its own
serialiser gets the same answer rather than a second list that drifts.

## The failure direction is over-redaction

`tokenCount` is redacted, and that is the cost. A field missing from a log line
is recoverable; a leaked token is not. The escape hatch is `allow`, which is
per-key and exact:

```typescript
createLogger({ redact: { allow: ['tokenCount'] } });
```

An `allow` entry does not un-redact the stem everywhere - `otherTokenCount` is
still redacted - because a whitelist that matches loosely is a bypass.

## What it refuses to do

- **A transport.** A sink is a function: `createConsoleSink()` writes one JSON
  line per entry (stderr for `warn`/`error`, stdout otherwise), and
  `createMemorySink()` keeps the last N entries for tests. A file, rotation or a
  `fetch` to a collector is a sink you write.
- **Sampling, tracing, metrics.** One line per event, not a platform.
- **Human formatting.** JSON, so a drain can read it and `jq` can too.
- **Guessing at an unlabelled secret.** A credential under a key called `id` is
  caught only if its shape says so.

## Bounds

A log line is a summary, and a hostile or merely large object is not allowed to
become an outage. The walk is bounded three ways: `maxDepth` (6), `maxArray`
(50) and `maxString` (2000 characters). A cycle becomes `[circular]`, a getter
that throws becomes `[unreadable]`, a value the walk cannot handle becomes
`[unserialisable]`.

## A log call never throws

Not on a hostile object, not on a getter that throws, not on a sink that throws.
A logger that can take down the request it was describing is worse than no
logger. The level is checked before any of that work happens, so a disabled
`debug` costs a comparison and not a walk of the object graph.

## Surface

| export | what it is |
| --- | --- |
| `createLogger(options)` | a logger: `debug`, `info`, `warn`, `error`, `child`, `isEnabled`, `level` |
| `isLevelEnabled(level, threshold)` | the threshold comparison, on its own |
| `redact(value, options)` | deep redaction, JSON-safe output |
| `redactString(text, options)` | the shape patterns, on one string |
| `isSecretKey(key, options)` | the by-name answer, for a caller's own serialiser |
| `serialiseError(error, options)` | name, message, stack and code, redacted |
| `createConsoleSink(options)` | one JSON line per entry |
| `createMemorySink(limit)` | the last N entries, for tests |
| `REDACTED` | `'[redacted]'`, one spelling so a grep finds every one |

Options: `level` (`debug`/`info`/`warn`/`error`/`silent`, default `info`), `sink`,
`bindings`, `redact`, `now` (a clock, for a test that wants a fixed `time`).
