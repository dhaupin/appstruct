---
permalink: throttler/
layout: default
title: Throttler
description: Caps calls per window and drops the excess, with a per-wrapper key so same-named functions do not share a bucket.
nav_order: 6
---

# Throttler

Enforces a maximum number of calls per time window. Unlike a debounce, it does
not wait for silence; it drops excess calls.

```typescript
const throttler = new Throttler({ limit: 10, window: 1000 });
const throttled = throttler.throttle(() => doWork());

throttled(); // runs
throttled(); // runs while under the limit
// once 10 calls are in the window, later calls return undefined
```

| Option | Default | Description |
|---|---|---|
| `limit` | `10` | Max calls per window; non-negative integer |
| `window` | `1000` | Window size in ms; must be greater than 0 |
| `now` | monotonic clock | Clock source in ms; inject one to drive time in a test |

`throttle(fn)` returns a wrapper with the same parameters. The wrapper returns
`fn(...args)` when the call is allowed and `undefined` when it is dropped. It
does not queue or delay calls.

Each call to `throttle` gets a unique bucket (`throttle:<n>`), so wrapping the
same function twice does not share a counter. Expired timestamps are pruned on
each call and empty buckets are removed.

`limit: 0` drops every call. `clear()` resets all buckets. `stats()` returns
`{ skewMs, tracked, uptime }`, where `skewMs` is how far the clock source was
pushed backwards and clamped away. `createThrottler(options)` is a factory
equivalent.

## Caveats

- The limiter is synchronous and per-instance. It is not a distributed rate
  limiter; use a shared store for multi-process limits.
- It measures the window on a [monotonic clock]({{ '/qos/clock/' | relative_url }}), so a
  backwards wall-clock step cannot extend a window. A forwards step in a custom
  source still can.
- The wrapper is a drop policy, not a queue. If the caller needs every call,
  use a queue or backpressure mechanism instead.
