# @creadev.org/cache

> An LRU with TTL, sized, with hit/miss/eviction stats.

[Creadev](https://creadev.org) · [appstruct](https://appstruct.creadev.org) · [docs](https://docs.creadev.org/appstruct/cache/) · [npm](https://www.npmjs.com/package/@creadev.org/cache) · [source](https://github.com/dhaupin/appstruct/tree/main/lib/cache)

[![npm](https://img.shields.io/npm/v/@creadev.org/cache)](https://www.npmjs.com/package/@creadev.org/cache)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

## Install

```bash
npm install @creadev.org/cache
```

## Usage

```typescript
import { Cache, LRU, createCache } from '@creadev.org/cache';

const cache = createCache<string>({ maxSize: 100, ttl: 60_000 });
cache.set('key', 'value');
cache.get('key');   // 'value'
cache.stats();      // { size, hits, misses, evictions, hitRate, bytes, maxBytes, rejected }
```

`LRU` extends `Cache` and is exported under its own name.

## API

| Member | Description |
|---|---|
| `new Cache(options?)`, `createCache(options?)` | `{ maxSize = 1000, maxBytes = 64 MiB, ttl = 3600000, measure? }` |
| `set(key, value, options?)` | Store, with an optional per-entry `ttl`. `false` when refused |
| `get(key)` | The value, or `undefined` when missing or expired |
| `has(key)`, `delete(key)`, `clear()` | Presence and removal |
| `clean()` | Drop expired entries, returns how many |
| `stats()` | `{ size, hits, misses, evictions, hitRate, bytes, maxBytes, rejected }` |
| `keys()`, `values()` | Snapshot of the live entries, without counting hits |
| `estimateBytes(value)` | The default measure: UTF-8 length for strings, JSON length otherwise |

## The byte budget

`maxSize` bounds how many entries there are. It does not bound how much memory
they cost: a thousand values of one megabyte each is a thousand-entry cache and
a gigabyte of heap. `maxBytes` is the budget that matters.

- Eviction is by recency of **access**, not of insertion. A read moves the key to
  the most-recent end; `has()` deliberately does not, so a presence check cannot
  change what gets evicted.
- A value larger than the whole budget is **refused**, not stored after evicting
  everything else. One oversized value should not be able to empty the cache on
  its way in. `stats().rejected` counts these.
- A value that **cannot be measured** is also refused. `JSON.stringify` throws on
  a cycle, and storing something whose size we cannot state breaks the budget by
  definition. Pass `measure` for values whose memory is not proportional to their
  JSON (a `Buffer` is measured by `byteLength` already).
- The default measure counts UTF-8 bytes, so `'é'` costs 2 and `'日本語'` costs 9.

## License

MIT
