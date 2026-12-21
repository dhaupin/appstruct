---
permalink: /
layout: default
title: creadev-storage docs
description: Named in-memory key-value stores with a bounded size, insertion-order eviction and a substring search - nothing is written to disk.
nav_order: 1
---

# creadev-storage docs

`@creadev.org/storage` is a named key-value store held in a `Map`, plus `Brain`,
which groups stores under names. Nothing here is durable: the name is a label,
not a path.

```bash
npm install @creadev.org/storage
```

The [README](https://github.com/dhaupin/appstruct/tree/main/lib/storage#readme)
carries the short API table. This page carries what the calls actually do,
because the name promises more than the code delivers.

## It is memory, and it is synchronous

```typescript
const store = createStorage<Row>('rows', { maxSize: 500 });
store.set('a', row);        // no await - there is nothing to wait for
store.get('a');             // the value, or undefined
```

`createStorage(name, { maxSize })` returns a `Storage`; `maxSize` defaults to
1000. There is no file, no `localStorage`, no serialisation, and no flush: a
restart loses everything. The README's `await` is harmless, but the methods are
synchronous and nothing is being persisted, so do not put anything here that a
restart must survive.

## Eviction is insertion order, not recency

When `set` would exceed `maxSize`, the oldest **inserted** key goes. A `get` does
not reorder anything, so this is FIFO, not LRU: a hot key set first is evicted
before a cold one set later. If the access pattern needs LRU, use
[cache](/cache/), which is built for it.

## The surface

| Member | Does |
| --- | --- |
| `set(key, value, meta?)` | store, keeping the original `createdAt` and moving `updatedAt` |
| `get(key)`, `getEntry(key)` | the value, or the whole `{ key, value, createdAt, updatedAt, meta }` |
| `has`, `delete`, `clear`, `size` | presence and removal |
| `keyList()`, `valueList()` | in insertion order |
| `search(query)` | case-insensitive substring over `JSON.stringify(value)` - a scan, not an index |

`Brain` is only namespacing: `brain.store('rows')` returns the same store on
every call, `list()` names them, `delete(name)` forgets one. Two `Brain`s do not
share stores, and neither survives a restart.
