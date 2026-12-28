# Changelog

## [Unreleased]

## [0.5.1] - 2026-12-28

- Depends on `@creadev.org/qos` `^0.8.0`, which caps a `Retry-After` at one
  hour by default. A patch release, because the range is the whole change and
  the previous one could not resolve the fixed version.

## [0.5.0] - 2026-12-22

`auth` depends on `qos` for time, and a session can now outlive the process that
issued it.

- `@creadev.org/qos/clock` is the import: `createClock` supplies the monotonic
  source (so a deadline is a clamped duration, not a wall guess) and
  `createClockGuard` supplies the freshness guard. `auth` no longer carries its
  own clamp.
- `exportSessions()` returns `{ id, token, createdAt, expiresAt, data }` and
  `restoreSessions(records, { maxLifetimeMs? })` adopts them, recomputing each
  deadline from what is left of `expiresAt` so a restart does not restart the
  expiry. It reports `{ restored, expired, implausible }`.
- A restored session is the one wall-stamp comparison in the package, so it goes
  through `createClockGuard().assertTrusted('restoring sessions')`: a clock step
  is a `ClockUntrustedError`, not a session that outlives its expiry or one that
  is voided early. The guard is injectable as `AuthOptions.guard`, and
  `createAuthGuard` is exported so a caller can share the instance.
- `exportSessions` carries raw bearer tokens, because `validateToken` compares
  the token itself. The docs say to store the dump like a credential; hashing is
  recorded as open work rather than changed here.
- Dependents' `qos` ranges move to `^0.7.0` for the new subpath:
  `escrow`, `lock`, `network`, `sandbox`.

Tests: 24 in this package, 6 of them new: a restore round-trip, an expired
record, an implausible one, the refusal through a step, the exported shape, and a
non-finite `expiresAt`.


## [0.4.0] - 2026-12-22

Session expiry and lockout are measured on a monotonic clock, so a backwards
wall-clock step can no longer extend either.

- `src/clock.ts`: `AuthClock` with `wall()` for display and `monotonic()` for
  deadlines, plus `monotonicSource` so a runtime without `performance.now` says
  so instead of degrading silently.
- `createSession` records `createdAt`/`expiresAt` from the wall clock and the
  deadline from the monotonic one; `validateSession`, `clean`, `recordFailure`
  and `isLockedOut` all compare monotonic values. A step back of an hour no
  longer revives an expired session or keeps a five-minute lockout armed.
- `AuthOptions.clock` injects a clock, which is how a test steps the wall clock
  without stepping time; `AuthOptions.requireMonotonic` throws
  `MonotonicClockUnavailableError` (`MONOTONIC_CLOCK_UNAVAILABLE`) rather than
  accepting the wall fallback.
- `AuthSession.expiresAt` stays a wall stamp and is documented as display-only.
- No dependency on `qos`: nothing here compares a wall stamp from outside the
  process, so `createClockGuard` would have no call site. The reason is recorded
  in the repo `AGENTS.md` and in the docs, along with the trigger to revisit it.
- 12 new tests, including the two steps: a backwards step that does not revive a
  session or a lockout, and a forwards step that expires normally.

## [0.3.3] - 2026-12-21

The package ships its own docs page, in the tarball and on the site.

- `docs/index.md` states the session id is not the token, and that the
  lockout ends with its window.
- A lockout now ends when `lockoutDuration` does, and the failure count
  resets with it. It was accepted and never consulted, so `isLockedOut`
  stayed true until `clearFailure` - which is a permanent lockout for the
  account it protects, and a denial of service an attacker can aim at a
  named user.

## [0.3.2] - 2026-12-20

- Tokens are compared in constant time, so a matching prefix no longer leaks
  through response timing. Session ids come from `randomBytes`, not
  `Math.random`.

### Fixed

- The published tarball carries `dist/`. The cut before this one shipped without a
  build output, so `npm install @creadev.org/auth` gave a package with no code in
  it. `prepublishOnly` now builds the workspace and runs the suite before any pack.

## [0.3.1] - 2026-05-11

Carried over from the standalone `creadev-auth` repo. That release predates this home, so the entry records the version and the day it shipped, not a written account of it.
