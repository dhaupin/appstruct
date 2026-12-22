# Changelog

## [Unreleased]

## [0.1.3] - 2026-12-22

Documentation only: the D1 question is answered rather than left implied.

- D1 is out of scope, and the reason is the transaction: no interactive
  `BEGIN`/`COMMIT`, no socket to pool, so a `Driver` for it would be a pool that
  pools nothing. An edge consumer writes the binding directly, or puts a port
  with a conformance suite in front of it.
- `@creadev.org/payments/store-d1` is the worked example: it types the binding
  structurally and loses the uniqueness and version races in SQLite rather than
  in a read-then-write between isolates.

## [0.1.2] - 2026-12-21

The package ships its own docs page, in the tarball and on the site.

- `docs/index.md` states the failure rules that a pool hides, which the
  README's API table cannot carry.

## [0.1.1] - 2026-12-21

Released from the appstruct monorepo, which is now this package's home.
The API is unchanged.

## [0.1.0] - 2026-12-21

First cut: mechanism only.

- `Driver` and `Connection` ports. SQL text plus parameters, because that is the
  shape every driver already has. No driver is bundled or imported.
- `createPool`: a ceiling on physical connections, a queue for the rest, an
  acquire timeout that rejects with `PoolTimeoutError`, idle expiry, and
  `drain()` that refuses new work and waits for borrowed connections.
- `pool.transaction`: `BEGIN`, callback, `COMMIT`, with `ROLLBACK` and rethrow on
  failure. A transaction whose `BEGIN` or `ROLLBACK` failed closes its
  connection rather than returning it to the pool.
- `pool:withConnection` / `pool.withConnection`: a connection that threw is
  closed, not reused.
- `stats()` for operators: size, idle, borrowed, waiting, opened.
