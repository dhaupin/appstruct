---
permalink: rate-limit/
layout: default
title: Rate limiting
description: The per-key limiter, its window semantics, and the throttle helpers that ride the same clock.
nav_order: 5
---

# Rate limiting

```ts
const limiter = new RateLimiter({ maxRequests: 30, windowMs: 60_000 });
const result = limiter.check('user-1', 'auth');
if (!result.allowed) {
  // result.retryAfter is seconds until the window resets
}
limiter.destroy(); // clear the cleanup timer and all keys
```

- `maxRequests: 0` blocks every request.
- The cleanup timer is `unref()`d in Node so a limiter does not pin a CLI or
  server process.
- `retryAfter` is in seconds; `resetAt` is an epoch millisecond timestamp.

## Which limiter for which deployment

`RateLimiter` keeps its counts in a `Map` inside one process. That is a budget
for a single Node server and it is **not an abuse boundary** anywhere else:

- a Cloudflare isolate starts with an empty map and shares nothing,
- a restart or a redeploy resets every budget,
- two instances each allow the full limit.

For an edge runtime or more than one instance, put the count where every
instance can see it:

```ts
import { createRateLimiter, memoryRateLimitStore } from '@creadev.org/security';

const limiter = createRateLimiter({
  maxRequests: 30,
  windowMs: 60_000,
  store: myD1Store(), // or Redis, or a Durable Object
});
const verdict = await limiter.check('user-1', 'auth');
```

The policy does not move: the store counts, the limiter decides. `increment` has
to be atomic across instances, because two requests that both read `count = 0`
and then write `1` allow one too many, and no policy in the limiter fixes a
store that cannot count. `memoryRateLimitStore()` is the reference store and the
right one for a test; it is still one process.

Windows are aligned to `windowStart` rather than anchored at the first request,
so instances agree on where a window begins without talking to each other. The
cost is the usual fixed-window burst across a boundary.

`throttle(fn, waitMs)` calls immediately, then at most once at the end of the
window with the latest arguments. `rafThrottle(fn)` coalesces to the next
animation frame and falls back to a 16 ms timer outside the browser.
