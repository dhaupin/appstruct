---
permalink: /
layout: default
title: creadev-api docs
description: A fetch wrapper that returns a result instead of throwing, retries what is worth retrying, and bounds every attempt with a timeout.
nav_order: 1
---

# creadev-api docs

`@creadev.org/api` is a small fetch wrapper: a base URL, default headers, a
timeout per attempt, and bounded retries. It answers with a result object rather
than throwing, so a caller decides what a failure means. The retry policy and the
timeout are [`@creadev.org/qos`](/qos/)'s - `withRetry` and `fetchWithTimeout` -
so there is one backoff and one abort in the family.

```bash
npm install @creadev.org/api
```

The [README](https://github.com/dhaupin/appstruct/tree/main/lib/api#readme)
carries install and the method list. This page carries the two things a method
list cannot show: what comes back, and what gets retried.

## What comes back

```typescript
interface ApiResponse<T> {
  ok: boolean;
  status: number;   // 0 only when no attempt got an answer
  data?: T;
  error?: string;   // the last failure: a thrown message, or `HTTP <status>`
}
```

A non-2xx response is a result, not an exception: `ok` is `false` and `status`
is what the server said. Only a request that never got a response ends at
`status: 0`, so a 503 that used up its retries is still reported as a 503. `await
get('/users')` does not throw for a 500, and a `try/catch` around it catches only
what the wrapper itself could not absorb.

## What gets retried

| Case | Retried? |
| --- | --- |
| The request threw - DNS, refused connection, abort on timeout | yes, up to `retries` (default 3) |
| A 5xx response | yes - the server is busy or broken, not wrong about the request |
| A 429 response | yes, and the wait is the server's `Retry-After` |
| Any other 4xx | **no** - a 404 does not become a 200, and three attempts cost three writes |
| A body that is not JSON | no - `data` is `undefined`, `ok` is whatever the status said |

Backoff between attempts is `retryDelay * 2^attempt` plus up to 25% jitter
(default `retryDelay` 1000 ms), and each attempt gets its own `timeout` (default
30000 ms). A `Retry-After` header - seconds or an HTTP date, parsed by
`parseRetryAfter` - replaces the backoff for that attempt: the server said when it
would be ready, which beats a guess.

A retried `POST` is a second write. The wrapper has no idempotency key and does
not add one, so a timeout on a create can leave two rows: pass the key yourself
and let the server deduplicate, or build the client with `retries: 0` for the
calls that must not repeat.

## Shaping a request

`baseUrl` is prefixed unless the path already starts with `http`. A body is
`JSON.stringify`-ed and `Content-Type: application/json` is set unless the
headers say otherwise. Per-request headers win over the client's defaults.

```typescript
const api = createApi({
  baseUrl: 'https://api.example.com',
  headers: { Authorization: `Bearer ${token}` },
  timeout: 5_000,
  retries: 2,
});

const res = await api.post<{ id: string }>('/users', { name: 'Ada' });
if (!res.ok) return report(res.status, res.error);
```

The module-level `get`, `post`, `put` and `del` use a shared default client with
no base URL; they are convenient for absolute URLs and nothing else. Anything
that carries a credential belongs on an instance you built.
