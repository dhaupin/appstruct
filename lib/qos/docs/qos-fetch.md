---
permalink: qos-fetch/
layout: default
title: qosFetch
description: Retry, timeout, and status-aware retries composed into one fetch call, with the unsafe-method rule.
nav_order: 4
---

# `qosFetch`

`qosFetch` combines retry, timeout, and status-aware retries for `fetch`.

```typescript
import { qosFetch } from '@creadev.org/qos';

const res = await qosFetch('https://api.example.com/data', {
  retries: 3,
  baseDelayMs: 1000,
  timeout: 15_000,
});
```

## Options

| Option | Default | Description |
|---|---|---|
| `retries` | `3` | Retry attempts after the first attempt |
| `baseDelayMs` | `1000` | Base delay |
| `maxDelayMs` | `30000` | Cap for the computed backoff; a `Retry-After` wait is not capped |
| `timeout` / `ms` | `15000` | Per-attempt timeout; `timeout` wins when both are set |
| `retryStatuses` | `[408, 429, 500, 502, 503, 504]` | Status codes that trigger a retry |
| `retryUnsafeMethods` | `false` | Also retry `POST`/`PATCH`; needs `idempotencyKey` |
| `idempotencyKey` | none | Sent on every attempt, so a retry is not a second request |
| `idempotencyHeader` | `Idempotency-Key` | Header the key travels in |

The remaining `RequestInit` fields (`method`, `headers`, `body`, `signal`, and
so on) are passed to `fetchWithTimeout`.

## Retry matrix

- Idempotent methods (`GET`, `HEAD`, `OPTIONS`, `PUT`, `DELETE`) retry
  retryable statuses and network, timeout, and abort errors.
- `POST` and `PATCH` make a single attempt unless `retryUnsafeMethods: true`,
  and that option is refused without an `idempotencyKey`: a retried POST the
  provider cannot recognise as a retry is a double charge waiting to happen.
- Other methods follow the same rule as `POST`/`PATCH`; they are not in the
  idempotent set.

## Return value

A retryable status is retried. If every attempt returns a retryable status,
`qosFetch` returns the last `Response` instead of throwing. Check
`response.ok` or `response.status`; the body is still readable.

Network, timeout, and abort errors are retried for retryable methods; when the
retry budget is exhausted, the last error is thrown. Non-retryable errors are
thrown immediately.

## Notes

- Retries are only safe for idempotent operations. `retryUnsafeMethods` is for
  the provider that deduplicates, and it now says so in the call:

  ```ts
  await qosFetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    retryUnsafeMethods: true,
    idempotencyKey: 'checkout:sub_123',
    body,
  });
  ```

  The header is built once, outside the retry loop, so every attempt carries
  the same value. A key that is not printable ASCII, or that disagrees with an
  `Idempotency-Key` the caller already set, is refused before anything is sent.
- The timeout applies per attempt, not to the whole retry sequence.
- A `Retry-After` header on a retryable response replaces the computed backoff.
  It is the server's request, so `maxDelayMs` caps only the backoff guess.
- The body of a response that will be retried is cancelled before the next
  attempt. The final response is returned with its body intact.
- Pass a caller `AbortSignal` through `signal`; `fetchWithTimeout` forwards it.
