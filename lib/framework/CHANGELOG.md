# Changelog

## [0.3.1] - 2026-12-20

First release, and it is a rewrite: the package did not compile before.

It re-exported `get` from storage, config, cache and api, and `release` from
lock and escrow, so the flat surface collided with itself and `tsc` refused it.

- Every component is re-exported under its own namespace: `framework.cache.get`,
  `framework.storage.get`, `framework.lock.release` and `framework.escrow.release`
  are now distinct.
- The `Framework` stub class is gone. Its `getVersions()` hardcoded `^0.3.1` for
  all sixteen packages, was already stale, and nothing called it.
- All fifteen dependencies are declared. The manifest listed two, so an install
  would have produced a package that re-exported fourteen missing modules.
