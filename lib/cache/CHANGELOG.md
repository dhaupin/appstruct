# Changelog

## [Unreleased]

## [0.4.1] - 2026-12-21

The package ships its own docs page, in the tarball and on the site.

- `docs/index.md` states the byte budget, and what a read does to eviction
  order, which the README's API table cannot carry.

## [0.4.0] - 2026-12-21

The entry ceiling bounded the count, not the memory.

- `maxBytes` (default 64 MiB) is a real budget, and `stats()` reports `bytes`,
  `maxBytes` and `rejected` against it.
- A value larger than the whole budget is refused instead of evicting everything
  to hold it. `set` now returns `false` for that, for an unmeasurable value (a
  cycle throws in the default measure), and for a measure that yields a
  non-finite or negative size.
- `measure` option replaces guessing: the default counts UTF-8 bytes for strings,
  JSON length for objects, `byteLength` for buffers.
- Eviction is by recency of access. It was by insertion order, so `LRU` was a
  FIFO with the wrong name. A read now moves the key to the most-recent end.
- `has()` no longer counts as a hit; `values()` no longer counts hits or reorders.
- The `accessOrder` array is gone: recency lives in the `Map`'s insertion order,
  so a read is O(1) instead of an `indexOf` plus a `splice` over every key.
- `estimateBytes` is exported so callers can measure the same way the cache does.

### Fixed

- The published tarball carries `dist/`. The cut before this one shipped without a
  build output, so `npm install @creadev.org/cache` gave a package with no code in
  it. `prepublishOnly` now builds the workspace and runs the suite before any pack.

## [0.3.1] - 2026-05-11

Carried over from the standalone `creadev-cache` repo. That release predates this home, so the entry records the version and the day it shipped, not a written account of it.
