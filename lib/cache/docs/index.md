---
permalink: /
layout: default
title: creadev-cache docs
description: An LRU with a byte budget as well as an entry ceiling, so one oversized value cannot empty the cache on its way in.
nav_order: 1
---

# creadev-cache docs

`@creadev.org/cache` is an in-process LRU with a TTL per entry and a byte budget.
`LRU` is the same class under a second name.

```bash
npm install @creadev.org/cache
```

The [README](https://github.com/dhaupin/appstruct/tree/main/lib/cache#readme)
carries the full API table. This page carries the two decisions that shape it:
what a read does to eviction order, and what happens to a value that does not
fit.

## Two ceilings, and only one of them is about memory

`maxSize` (default 1000) bounds how many entries there are. It does not bound
what they cost: a thousand values of a megabyte each is a thousand-entry cache
and a gigabyte of heap. `maxBytes` (default 64 MiB) is the budget that matters,
and `stats().bytes` reports what is actually held against it.

| Value | What happens |
| --- | --- |
| Fits in the remaining budget | stored, and eviction stops as soon as it fits |
| Larger than the whole budget | **refused** - `set` returns `false`, `stats().rejected` counts it |
| Cannot be measured | refused - a cycle throws in the default measure, and a size we cannot state breaks the budget by definition |

Refusing rather than evicting is the point: one oversized value should not be able
to empty the cache on its way in, and a value we cannot measure should not be
stored under a budget it may already exceed.

## Recency is access, not insertion

A `get` moves the key to the most-recent end. `has()` deliberately does not, so a
presence check cannot change what gets evicted next. `keys()` and `values()` are
snapshots and do not count as hits either.

That makes the hit rate in `stats()` mean what it says: `hits / (hits + misses)`
over real reads, not over internal bookkeeping.

## Expiry

`ttl` (default one hour) applies to entries stored without their own, and
`set(key, value, { ttl })` overrides it per entry. An expired entry reads as
`undefined` and is dropped on the way; `clean()` sweeps the rest and returns how
many it removed.

`estimateBytes(value)` is the default measure - UTF-8 length for a string, JSON
length otherwise - so `'é'` costs 2 bytes and `'日本語'` costs 9. Pass `measure` when
a value's memory is not proportional to its JSON; a `Buffer` is already measured
by `byteLength`.
