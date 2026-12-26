# @creadev.org/qos

> Retry, timeout, bulkhead, throttler and circuit breaker.

[Creadev](https://creadev.org) · [appstruct](https://appstruct.creadev.org) · [docs](https://docs.creadev.org/appstruct/qos/) · [npm](https://www.npmjs.com/package/@creadev.org/qos) · [source](https://github.com/dhaupin/appstruct/tree/main/lib/qos)

[![npm](https://img.shields.io/npm/v/@creadev.org/qos)](https://www.npmjs.com/package/@creadev.org/qos)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Creadev](https://img.shields.io/badge/Creadev-creadev.org-6f42c1)](https://creadev.org)

## Install

```bash
npm install @creadev.org/qos
```

## Docs

Full contracts and failure semantics live at
[docs.creadev.org/appstruct/qos](https://docs.creadev.org/appstruct/qos/). Each page
is also readable in the repo:

- [retry](./docs/retry.md) - `withRetry`, `retryable`, `CircuitBreaker`
- [timeout](./docs/timeout.md) - `withTimeout`, `timeoutSignal`, `fetchWithTimeout`
- [qosFetch](./docs/qos-fetch.md) - retries and timeout for `fetch`
- [bulkhead](./docs/bulkhead.md) - concurrency isolation
- [throttler](./docs/throttler.md) - per-wrapper call-rate limiting
- [http](./docs/http.md) - `isSecureRequest`

## Usage

### Retry with backoff

```typescript
import { withRetry } from '@creadev.org/qos';

const data = await withRetry(() => fetchData(), {
  retries: 3,
  baseDelayMs: 1000,
});
```

### Circuit breaker

```typescript
import { CircuitBreaker } from '@creadev.org/qos';

const breaker = new CircuitBreaker({
  failureThreshold: 5,
  successThreshold: 3,
  resetTimeoutMs: 30_000,
});

try {
  const result = await breaker.execute(() => apiCall());
} catch (err) {
  // Circuit open - failure threshold reached
}
```

### Timeout

```typescript
import { withTimeout } from '@creadev.org/qos';

const result = await withTimeout(() => fetchData(), { ms: 5000 });
```

### qosFetch

```typescript
import { qosFetch } from '@creadev.org/qos';

const res = await qosFetch('https://api.example.com/data', {
  retries: 3,
  timeout: 15_000,
});
if (!res.ok) {
  // Retryable statuses return the last response after the retry budget.
}
```

### Throttler

```typescript
import { Throttler } from '@creadev.org/qos';

const t = new Throttler({ limit: 10, window: 1000 });
const throttled = t.throttle(() => doWork());
throttled(); // Dropped calls return undefined.
```

### Bulkhead

```typescript
import { Bulkhead } from '@creadev.org/qos';

const b = new Bulkhead({ concurrency: 5 });
await b.run(() => apiCall()); // Queued if all slots are busy.
```

### Secure request detection

```typescript
import { isSecureRequest } from '@creadev.org/qos';

const secure = isSecureRequest(request.headers);
```

## API

### withRetry

| Option | Type | Default | Description |
|---|---|---|---|
| `retries` | `number` | `3` | Retry attempts after the first failure |
| `baseDelayMs` | `number` | `1000` | Base delay |
| `maxDelayMs` | `number` | `30000` | Cap for the computed backoff; `Retry-After` waits are not capped |
| `backoffMultiplier` | `number` | `2` | Exponential multiplier |
| `jitter` | `boolean` | `true` | Add 0-25% jitter |
| `retryableErrors` | `(error) => boolean` | built-in | Retry predicate |

### CircuitBreaker

| Member | Description |
|---|---|
| `execute(fn)` | Run `fn` under the breaker |
| `status` | `'closed' \| 'open' \| 'half-open'` |
| `retryAfter` | Milliseconds until the next probe |
| `canExecute` | Whether a call is currently admitted |
| `clockSkew` | Millis of backwards clock movement the breaker ignored |
| `reset()` | Return to `closed` |

### Clock

Every duration in this package is measured with `createClock()`, which reads
`performance.now()` - monotonic - and clamps any source that moves backwards:

| Member | Description |
|---|---|
| `createClock(source?)` | A `Clock` that never goes backwards |
| `clock.now()` | Milliseconds, monotonically non-decreasing |
| `clock.skew()` | Total milliseconds of backwards movement clamped away |

`Date.now()` is a wall clock: NTP steps it, containers resync it, a suspended
laptop resumes hours away from where it stopped. A breaker that opened for 30 s
would stay open for as long as the clock stayed behind the open timestamp, and a
rate-limit window would lock out for the length of the step. `now?: () => number`
on `CircuitBreaker` and `Throttler` is only for tests; production uses the
default.

A forwards step in a custom source cannot be fixed by clamping - it is reported
by nothing and simply behaves as elapsed time - so the default source is the one
to use.

### Timeout

| Member | Description |
|---|---|
| `withTimeout(fn, { ms, message })` | Reject if `fn` does not settle in time |
| `timeoutSignal(ms)` | `AbortSignal` that aborts after `ms` |
| `fetchWithTimeout(url, { timeoutMs, signal })` | `fetch` with timeout and caller signal forwarding |

### qosFetch

| Option | Default | Description |
|---|---|---|
| `retries` | `3` | Retry attempts |
| `baseDelayMs` | `1000` | Base delay |
| `maxDelayMs` | `30000` | Cap for the computed backoff; `Retry-After` waits are not capped |
| `timeout` / `ms` | `15000` | Per-attempt timeout |
| `retryStatuses` | `[408, 429, 500, 502, 503, 504]` | Statuses to retry |
| `retryUnsafeMethods` | `false` | Retry `POST`/`PATCH`; requires `idempotencyKey` |
| `idempotencyKey` | none | Same key on every attempt |

A retryable response with `Retry-After` waits what the server asked for; the
body of a response that will be retried is cancelled, while the final response
keeps its body readable.

### Throttler

| Member | Description |
|---|---|
| `new Throttler({ limit, window })` | Max calls per window |
| `throttle(fn)` | Wrap; returns `undefined` when dropped |
| `clear()` | Clear all buckets |
| `stats()` | `{ tracked, uptime }` |

### Bulkhead

| Member | Description |
|---|---|
| `new Bulkhead({ concurrency })` | Maximum concurrent calls |
| `run(fn)` | Execute, queue if at capacity |
| `isFull()` | Whether all slots are busy |
| `getStatus()` | `{ running, queued, uptime }` |

### isSecureRequest

Accepts `Headers` or a header record and reports whether the request arrived
over HTTPS according to proxy headers. See the [http docs](./docs/http.md) for
the trust boundary.

## Clock guard

`createClock()` keeps durations on a monotonic source. Freshness is a different
question, and `createClockGuard()` is the half that refuses to answer it while the
wall clock is untrusted:

```typescript
import { createClockGuard } from '@creadev.org/qos';

const guard = createClockGuard();
guard.withinWindow(seenAt, 60_000);   // throws ClockUntrustedError while untrusted
guard.isBefore(holdExpiresAt);
```

Durations always answer; freshness refuses. [Full contract](./docs/clock.md).

## License

MIT
