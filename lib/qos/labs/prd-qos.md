# PRD — @creadev.org/qos

Status: 0.6.0 · 2026-12-21 · lane `QOS`
Parent: [prd-appstruct.md](../../labs/prd-appstruct.md) · Tasks: [QOS.md](../../labs/tasks/QOS.md)

## What it is for

Retry, timeout, bulkhead, throttler and circuit breaker. The primitives the other components build on.

It is a-la-carte: a project can install it without appstruct and without any
other component. It is not a meta-package and it does not know the others exist
beyond what it declares.

## Surface

`Bulkhead`, `BulkheadFullError`, `CircuitBreaker`, `ClockUntrustedError`, `Throttler`, `calculateDelay`, `createBulkhead`, `createClock`, `createClockGuard`, `createThrottler`, `fetchWithTimeout`, `isSecureRequest`, `qosFetch`, `retryable`, `timeoutSignal`, `withRetry`, `withTimeout`

58 test(s).

## Depends on

- none

## What it refuses to do

- Knowing anything about HTTP or a domain.
- Global state — every helper is per instance.
- Silent retries: a retry is observable.

## Open work

- **document bulkhead and throttler semantics** — The tests are good; the docs do not say what the limits count.

## Contract

The component contract in [prd-appstruct.md §4](../../labs/prd-appstruct.md)
applies: standalone, declared siblings, clean tarball, dated receipt, tests that
can fail, and a repo's worth of docs. No import of appstruct, ever.
