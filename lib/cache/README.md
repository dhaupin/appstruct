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
cache.stats();      // { size, hits, misses, evictions, hitRate }
```

`LRU` extends `Cache` and is exported under its own name.

## API

| Member | Description |
|---|---|
| `new Cache(options?)`, `createCache(options?)` | `{ maxSize = 1000, ttl = 3600000 }` |
| `set(key, value, options?)` | Store, with an optional per-entry `ttl` |
| `get(key)` | The value, or `undefined` when missing or expired |
| `has(key)`, `delete(key)`, `clear()` | Presence and removal |
| `clean()` | Drop expired entries, returns how many |
| `stats()` | `{ size, hits, misses, evictions, hitRate }` |
| `keys()`, `values()` | Snapshot of the live entries |

## License

MIT
