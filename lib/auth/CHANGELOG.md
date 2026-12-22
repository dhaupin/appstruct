# Changelog

## [Unreleased]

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
