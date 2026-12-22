---
permalink: clock/
layout: default
title: Clock
description: A monotonic clock for durations, and a guard that refuses a freshness answer while the wall clock is untrusted.
nav_order: 8
---

# Clock

`createClock()` wraps a millisecond source so it never moves backwards. The
timers in this package measure durations, and `Date.now()` is a wall clock: NTP
steps it, a container resyncs it, a laptop resumes from sleep and it jumps by
hours in either direction. Every duration measured against it inherits the jump.

Both live behind `@creadev.org/qos/clock`, so a package that only needs time
does not pull the whole of `qos`:

```typescript
import { createClock } from '@creadev.org/qos/clock';

const clock = createClock();      // performance.now(), monotonic
clock.now();                       // milliseconds
clock.skew();                      // ms of backwards movement that was clamped
```

`performance.now()` is the default source when the runtime has one. A supplied
source is clamped, so it cannot go backwards either, and the total clamped
movement is reported by `skew()`. A source that returns a non-finite number
throws.

## What it fixes

- A circuit breaker opens for 30 s and stays open for three hours after a
  backwards step, because `now` never reaches `openedAt + 30s`.
- A limiter counts calls from ten minutes ago as current, so it locks out.
- A forwards step opens the window early.

## What it does not fix

A forwards jump in a custom wall-clock source. Clamping can hold time still but
cannot un-spend it. Use the default source.

## `createClockGuard()`: freshness is a different question

`createClock()` is right for durations and insufficient for freshness. A
duration asks how long something took, and time standing still is a safe answer.
Freshness asks whether a wall stamp is still inside its window, and a wall step
does not make time pass - it makes the comparison wrong:

- a backwards step re-admits a replay, because the window looks fresh again;
- a forwards step voids a live hold or session at once.

Neither answer is an error, which is what makes both worth refusing. So the
guard samples the wall and monotonic clocks together and refuses while they
disagree:

```typescript
import { createClockGuard, ClockUntrustedError } from '@creadev.org/qos';

const guard = createClockGuard();          // budget 1000 ms, settle 60000 ms

guard.trusted();                            // samples first, then answers
guard.withinWindow(seenAt, 60_000);         // "is this nonce still inside its TTL"
guard.isBefore(holdExpiresAt);              // "is this hold still live"
```

Ordinary time passing moves both clocks by the same amount, so
`wallDelta - monoDelta` is zero. A step leaves the difference behind, and a
difference beyond `budgetMs` marks the clock untrusted. Trust returns after
`settleMs` of monotonic calm, measured on the monotonic clock so the wait cannot
itself be shortened by the clock being wrong.

Every decision samples, so a caller that never ran a timer cannot read a
freshness answer through a step it did not notice. While untrusted, the helpers
throw `ClockUntrustedError` (`code: 'CLOCK_UNTRUSTED'`) rather than answering.

A stamp from the future refuses too: `now - at` is negative, and a naive age
check calls that fresh, which is exactly how a backwards step admits a replay.

### The policy split

| Question | Clock | While the clock is untrusted |
| --- | --- | --- |
| a duration: breaker window, rate limit, retry delay, throttle | monotonic | answer, never refuse |
| freshness: nonce TTL, hold liveness, session age | wall, sampled against monotonic | refuse |

### Where this repository answers freshness

| Call site | Kind | Decision |
| --- | --- | --- |
| `auth` `validateSession` | duration | **decided**: the deadline is a monotonic duration from `createClock`, so a step cannot extend a session. Nothing to refuse - the answer is measured, not guessed |
| `auth` `isLockedOut` | duration | **decided**: same, on the same clock |
| `auth` `restoreSessions` | freshness: a stored `expiresAt` against the wall clock | **decided**: `createClockGuard().assertTrusted('restoring sessions')`, so a step is `ClockUntrustedError` rather than an extended or voided session |
| `escrow` `canUseQuota` window | duration | answers on `Date.now()` today; moving it to the monotonic clock is a duration fix, not a refusal |
| `escrow` approval `timestamp` | recorded, never compared | nothing to decide |
| `security` rate-limit windows, firewall timing | duration | as `escrow` |
| `security` nonces and replay | none exists | this package has no replay store; a consumer that adds one owns the freshness decision |

The audit is the point of the table: a freshness answer that is not listed here
is one nobody decided.

## Injecting time

`Throttler` and `CircuitBreaker` both accept `now`, so a test can drive time
instead of sleeping:

```typescript
let t = 0;
const breaker = new CircuitBreaker({ failureThreshold: 1, resetTimeoutMs: 1_000, now: () => t });
```

`ThrottlerStats.skewMs` and `CircuitBreaker.clockSkew` report how far the source
was pushed back and ignored.
