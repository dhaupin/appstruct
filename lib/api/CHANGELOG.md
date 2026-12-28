# Changelog

## [Unreleased]

## [0.4.1] - 2026-12-28

- Depends on `@creadev.org/qos` `^0.8.0`, which caps a `Retry-After` at one
  hour by default. A patch release, because the range is the whole change and
  the previous one could not resolve the fixed version.

## [0.4.0] - 2026-12-22

The retry loop was a second, worse copy of `qos`'s, and it had a bug worth naming:
`fetch` does not throw on a 503, so the loop returned a server error to the caller
on the first attempt. The client had `retries: 3` and never used them for the case
that matters.

- `withRetry` from `@creadev.org/qos/retry` replaces the loop, and
  `fetchWithTimeout` from `@creadev.org/qos/timeout` replaces the hand-rolled
  abort, so the timer cleanup is one implementation rather than two.
- A 5xx or a 429 is retried; any other 4xx is returned immediately. A 404 does not
  become a 200, and three attempts on a rejected write cost three writes.
- `Retry-After` replaces the backoff for that attempt. New export
  `parseRetryAfter(value, now?)` reads delay-seconds or an HTTP date and returns
  milliseconds, or `null` when the header is unusable.
- When the retries run out on a 5xx, the response is reported with its status and
  body instead of `status: 0`: a 503 that ran out of attempts is still a 503.
- Backoff now carries `qos`'s jitter (up to 25%), which the old fixed
  `retryDelay * 2^attempt` did not, so a fleet recovering from one outage stops
  retrying in lockstep.

Additive: `parseRetryAfter` is new, and `ApiResponse` keeps its shape.

Tests: 12 in this package, up from 7. The new ones cover a retried 503, a retried
429, a 404 that is not retried, the last status after exhaustion, `Retry-After`
winning over a 30 s backoff, and the parser's two forms.


## [0.3.6] - 2026-12-21

### Fixed

- A request that threw left its abort timer armed for the rest of the timeout,
  so a long-lived client accumulated one timer per attempt and a process that
  had finished its work could not exit until the last one fired.

## [0.3.5] - 2026-12-21

### Fixed

- A re-cut, with no change to the package. 0.3.4 shipped this code, and the
  ladder that judged it asked the registry about the monorepo's own
  `appstruct@1.0.0` instead of the package being cut, so it reported a 404 on a
  tarball that was correct. The tree now pins the coreforge that takes the
  package identity from the lane, and 0.3.5 is the cut that proves the ladder.

## [0.3.4] - 2026-12-21

### Added

- A CommonJS build. `require('@creadev.org/api')` used to throw
  `ERR_PACKAGE_PATH_NOT_EXPORTED`: the exports map named only an `import`
  condition, so a CJS consumer could not load the package at all. The tarball now
  carries `dist/cjs/` beside `dist/`, the same shape qos and security ship.

## [0.3.3] - 2026-12-21

The package ships its own docs page, in the tarball and on the site.

- `docs/index.md` states what comes back and what gets retried, which the
  README's API table cannot carry.

## [0.3.2] - 2026-12-21

Released from the appstruct monorepo, which is now this package's home.

### Fixed

- The published tarball carries `dist/`. The cut before this one shipped without a
  build output, so `npm install @creadev.org/api` gave a package with no code in
  it. `prepublishOnly` now builds the workspace and runs the suite before any pack.

## [0.3.1] - 2026-05-11

Carried over from the standalone `creadev-api` repo. That release predates this home, so the entry records the version and the day it shipped, not a written account of it.
