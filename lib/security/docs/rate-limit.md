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
  store: createD1RateLimitStore(env.DB), // or Redis, or a Durable Object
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

### D1

`@creadev.org/security/rate-limit-d1` ships the store every Pages and Worker
adopter was writing by hand.

```ts
import { createRateLimiter } from '@creadev.org/security/rate-limit';
import { createD1RateLimitStore, pruneRateLimits, RATE_LIMIT_DDL } from '@creadev.org/security/rate-limit-d1';

// Apply RATE_LIMIT_DDL with your own migration tool. It is never run on import.
const limiter = createRateLimiter({
  maxRequests: 120,
  windowMs: 60_000,
  store: createD1RateLimitStore(env.DB),
});
```

Four rules, each one a way a counter goes wrong:

- **`increment` is one statement.** One upsert with a `CASE`, so two isolates
  cannot both read `0` and both admit. A `SELECT` then an `UPDATE` is the bug
  this store exists to not have.
- **The window comparison is equality.** A stored `window_start` that differs
  from the caller's - earlier *or later* - is a different window and starts at 1.
  Later matters: a PoP can legitimately be a few seconds ahead, and its row must
  not be counted against a slower clock's window.
- **`read` reports this window or nothing.** A row from another window is not a
  count, so `remaining()` answers the full limit rather than a stale one.
- **Pruning is sampled.** `pruneRateLimits(env.DB, Date.now())` is one write, so
  run it on a small fraction of requests: `if (Math.random() < 0.01) ...`. It is
  housekeeping, never a gate. A row whose window ends exactly at the cutoff is
  kept, because a clock a millisecond fast would otherwise lose a live count.

A refused request still increments the counter, and that cannot extend the
block: `resetAt` comes from `windowStart`, not from the last request, so the
window ends when it ends and a throttled caller is back at the next boundary.

`throttle(fn, waitMs)` calls immediately, then at most once at the end of the
window with the latest arguments. `rafThrottle(fn)` coalesces to the next
animation frame and falls back to a 16 ms timer outside the browser.
