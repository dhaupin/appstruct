# Changelog

All notable changes to this package. Format: [Keep a Changelog](https://keepachangelog.com/).
Versions follow the repo release lane: one tag per package, `<name>@<version>`.

## [Unreleased]

## [0.1.1] - 2026-12-26

`createLogger` now refuses an inherited object key as a level.

- The old check was `level in LEVELS`, which also accepts `toString`,
  `constructor`, and `__proto__`. Those built a logger whose `isEnabled('error')`
  was false, so a configuration value that was not a level became silence
  instead of the promised construction error.
- The check is now an own-property test. The valid levels and the 0.1.0 contract
  are unchanged.

## [0.1.0] - 2026-12-22

First release: structured logging that redacts before it writes.

- `createLogger({ level, sink, bindings, redact, now })` with `debug`, `info`,
  `warn`, `error`, `child` and `isEnabled`. `silent` is a threshold, never an
  entry. An unknown level throws at construction instead of silently turning
  logging off.
- `redact(value)` walks an object and returns something JSON-safe: secrets by key
  (`password`, `apiKey`, `authorization`, and stems such as `db_password`), and
  secrets by shape (`Bearer`, JWT, GitHub, Stripe, AWS, Slack, credentials in a
  URL, sensitive query parameters).
- `redactString`, `isSecretKey` and `serialiseError` are exported, so a caller
  with its own serialiser gets the same answer rather than a second list.
- Bounded on purpose: `maxDepth` 6, `maxArray` 50, `maxString` 2000. A cycle is
  `[circular]`, a getter that throws is `[unreadable]`, an unwalkable value is
  `[unserialisable]`.
- `createConsoleSink()` writes one JSON line per entry, stderr for `warn` and
  `error`; `createMemorySink(limit)` keeps the last N entries and refuses a limit
  that would leak.
- A log call never throws: not on a hostile object, not on a throwing getter, not
  on a sink that throws. The level is checked before any of that work.
- Over-redaction is the chosen failure direction; `allow` is the exact,
  per-key escape hatch and does not un-redact a stem elsewhere.

Tests: 46 across two files, every one of them a hostile or edge input - a token
under a harmless key, a credential in a URL, a cycle, a depth bomb, a throwing
getter, a throwing sink, a proxy whose `ownKeys` throws, a scalar payload, and a
child logger that must inherit the sink, level and clock.
