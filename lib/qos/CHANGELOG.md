# Changelog

All notable changes to `@creadev.org/qos` are documented here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.8.0] - 2026-12-28

- **A `Retry-After` is capped at one hour by default.** The header is
  upstream-controlled: `Retry-After: 999999999` is thirty years, which Node
  silently clamps to 24.8 days and the caller waits for. `maxRetryAfterMs` sets
  the cap, and `Infinity` restores the old "whatever the server asked for"
  behaviour. This is a behaviour change for a `Retry-After` longer than an hour,
  which is why the minor version moves.

## [0.7.2] - 2026-12-26

`qosFetch` follows the same `Retry-After` and body-lifecycle rules as `api`.

- A retryable 429/503 that carries `Retry-After` waits what the server asked for
  instead of the computed backoff. The wait is the server's request, so
  `maxDelayMs` caps only the computed backoff, not this value.
- The body of a response that will be retried is cancelled before the next
  attempt. The final response is returned with its body intact, so a caller can
  still read the status that exhausted the budget.

## [0.7.1] - 2026-12-22

`RetryOptions.delayFor` lets a caller replace the computed backoff for a given
failure, which is how a server's `Retry-After` reaches the retry loop.

- `delayFor(error, attempt, computedMs)` is called only when a retry is about to
  happen, and its return value is the wait. A non-finite or negative value is a
  `RangeError`, because a delay that is not a number is a busy loop.
- `api` is the first caller: it parses `Retry-After` (seconds or an HTTP date) and
  passes it through, so a 429 waits what the server asked for instead of the
  backoff guess.


## [0.7.0] - 2026-12-22

`clock` is a subpath, so a package that needs time does not pull the whole of
`qos`.

- `@creadev.org/qos/clock` re-exports `createClock`, `createClockGuard`,
  `ClockUntrustedError` and their types. The root entry is unchanged.
- `auth` is the first dependent to use it: deadlines from `createClock`, and the
  guard for the one wall comparison it has, a session restored from a stored
  `expiresAt`. The audit table in `docs/clock.md` records that decision for the
  three `auth` call sites it used to list as unwired.
- Dependents' ranges move to `^0.7.0` (`escrow`, `lock`, `network`, `sandbox`),
  which the workspace-ranges gate requires: `^0.6.0` does not reach `0.7.0`, and
  a nested registry copy is what that gate exists to prevent.


The standalone `creadev-qos` repository was folded into this monorepo and deleted,
so its links are gone.

- The `compare` and `releases/tag` link definitions at the foot of this file
  pointed at `github.com/dhaupin/creadev-qos`, which now returns 404. They are
  removed; the entries above keep their dates and their text.
- The package docs render at https://docs.creadev.org/appstruct/qos/ - the old
  `docs.creadev.org/creadev-qos` address is a 404. The 0.4.0 note below recorded
  the site as it stood then; the address in it is historical, not current.

## [0.6.0] - 2026-12-22

`createClock` keeps durations on a monotonic source, which is right for a
breaker window and insufficient for freshness: a wall step does not make time
pass, it makes a wall comparison wrong. This adds the other half.

- `createClockGuard()` samples wall and monotonic time together and marks the
  clock untrusted when `wallDelta - monoDelta` exceeds `budgetMs` (default
  1000). Trust returns after `settleMs` (default 60000) of monotonic calm, so the
  wait cannot be shortened by the clock being wrong.
- `trusted()`, `assertTrusted(decision)`, `withinWindow(atWall, maxAgeMs)` and
  `isBefore(timeoutWall)` refuse with `ClockUntrustedError`
  (`code: 'CLOCK_UNTRUSTED'`) rather than answering. Every decision samples
  first, so a caller that never ran a timer cannot read a freshness answer
  through a step it did not notice.
- A stamp from the future refuses as well: `now - at` is negative, and a naive
  age check calls that fresh, which is how a backwards step admits a replay.
- The docs record the policy split and an audit of every place this repository
  answers freshness, including the two `auth` call sites that should adopt the
  guard once the `auth` -> `qos` dependency edge is decided.

Additive: `createClock` is unchanged and still the right answer for durations.

## [0.5.0] - 2026-12-22

- `qosFetch` takes `idempotencyKey` and `idempotencyHeader`. The header is built
  once, outside the retry loop, so every attempt carries the same key and the
  provider can collapse a retry onto the first request.
- `retryUnsafeMethods: true` on a non-idempotent method now requires a key and
  is refused without one. The option existed to make a retry safe; retrying a
  POST the provider cannot recognise was the failure it was meant to prevent.
- A key that is not printable ASCII, or that disagrees with an `Idempotency-Key`
  the caller already set, is refused before the first attempt.

Breaking: a caller that set `retryUnsafeMethods` without a key now gets a
`RangeError` at the call site instead of a silent unsafe retry.


## [0.4.1] - 2026-12-21

The package ships its own docs page, in the tarball and on the site.

- `docs/index.md` states what each primitive guarantees under load - the breaker's
  half-open probe, the limiter's window, the retry budget - which the README's
  table cannot carry.


## [0.4.0] - 2026-12-21

Durations are measured with a monotonic clock, not the wall clock.

- New `createClock`: `performance.now()` by default, clamped so it cannot move
  backwards, with `skew()` reporting the total movement it ignored.
- `CircuitBreaker` and `Throttler` take `now?: () => number` for tests and use
  the monotonic clock otherwise. A backwards wall-clock step (NTP, container
  resync, resume from suspend) no longer holds a breaker open for the length of
  the step, or locks a rate limiter out for it.
- `CircuitBreaker.clockSkew` and `ThrottlerStats.skewMs` report what was clamped,
  so the condition is visible rather than silent.
- `Bulkhead` uptime uses the same clock; it could previously go negative.
- A clock source that returns a non-finite number throws instead of poisoning
  every comparison with `NaN`.

### Added

- A docs site at https://docs.creadev.org/creadev-qos: the Jekyll rig from
  `dhaupin/coreforge` (docs-only profile), with every page carrying frontmatter
  and a `docs/_data/nav.yml` entry.
- `npm run site:check` and `npm run site:doctor` (the coreforge gate battery over
  this tree), and `npm run site:sync` / `npm run site:sync:check` for the derived
  docs config.
- A "Use with Vant" page covering the pod QoS page and the contracts it shares
  with this package.

### Changed

- `publish.yml` is generated by `coreforge publish declare` and publishes with
  npm trusted publishing (OIDC). The `NPM_TOKEN` flow is gone; the lane now
  packs, publishes, cuts the release, and verifies the served tarball.
- CI runs on `staging` as well as `main`, pins every action by SHA, and gates on
  `sync:check` and `check`.
- `prepublishOnly` runs the build, the tests, and `sync:check`.

### Fixed

- ESM and CommonJS entrypoints resolve every relative module; the package now ships a `dist/cjs` build with matching declarations.
- The published tarball excludes `src/`, tests, CI workflows, and repo-only config.

### Changed

- Development tooling is on Vitest 5.1.2 and TypeScript 7.1.2; CI uses Node 26 LTS and current GitHub Actions.

## [0.3.4] - 2026-12-16

### Added

- `Bulkhead` accepts `maxQueue` (default 1000; `0` disables queueing) and rejects excess calls with `BulkheadFullError`, exported from the package root with a `queued` field.
- `CircuitBreaker` accepts `halfOpenMaxCalls` (default 1) to cap concurrent half-open probes.
- `isSecureRequest` reads `Forwarded` (`proto=`), `X-Forwarded-Ssl`, and `Front-End-Https`.
- 9 regression tests covering the changes below.

### Fixed

- `withRetry` throws `RangeError` for negative/fractional `retries` or a non-finite/negative delay or multiplier instead of throwing `undefined`.
- `timeoutSignal`, `withTimeout`, and `fetchWithTimeout` reject negative or non-finite timeouts.

### Changed

- `CHANGELOG.md` is now published with the package.

## [0.3.3] - 2026-12-16

### Fixed

- `qosFetch` retries retryable HTTP statuses for idempotent methods, requires `retryUnsafeMethods` for POST/PATCH, returns the last response when the retry budget is exhausted, and accepts the `timeout` alias.
- `fetchWithTimeout` preserves a caller-supplied `AbortSignal`; `timeoutSignal` unrefs its fallback timer.
- `CircuitBreaker` admits probes in half-open until `successThreshold` successes close it.
- `Bulkhead` drains its queue (fixing a queue deadlock) and validates `concurrency`.
- `Throttler` uses a unique key per wrapper and prunes expired keys.
- `isSecureRequest` matches proxy headers case-insensitively and documents the trust boundary.

### Added

- Documentation lane under `docs/`.

## [0.3.2] - 2026-12-16

### Added

- `qosFetch` export.

## [0.3.1] - 2026-12-16

### Added

- `qos-fetch` export.

### Fixed

- Validate the npm token before publishing.

## [0.1.0] - 2026-12-14

### Added

- Initial release: retry, timeout, throttler, bulkhead, circuit breaker, and secure-request primitives.
