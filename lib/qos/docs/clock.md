---
permalink: clock/
layout: default
title: Clock
description: A monotonic clock for the durations the breaker and the limiter measure, so a wall-clock step cannot stretch a timeout or a window.
nav_order: 8
---

# Clock

`createClock()` wraps a millisecond source so it never moves backwards. The
timers in this package measure durations, and `Date.now()` is a wall clock: NTP
steps it, a container resyncs it, a laptop resumes from sleep and it jumps by
hours in either direction. Every duration measured against it inherits the jump.

```typescript
import { createClock } from '@creadev.org/qos';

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

## Injecting time

`Throttler` and `CircuitBreaker` both accept `now`, so a test can drive time
instead of sleeping:

```typescript
let t = 0;
const breaker = new CircuitBreaker({ failureThreshold: 1, resetTimeoutMs: 1_000, now: () => t });
```

`ThrottlerStats.skewMs` and `CircuitBreaker.clockSkew` report how far the source
was pushed back and ignored.
