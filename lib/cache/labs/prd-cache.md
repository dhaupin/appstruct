# PRD — @creadev.org/cache

Status: 0.4.1 · 2026-12-21 · lane `CACHE`
Parent: [prd-appstruct.md](../../labs/prd-appstruct.md) · Tasks: [CACHE.md](../../labs/tasks/CACHE.md)

## What it is for

An LRU with TTL, sized, with hit/miss/eviction stats. The one thing every service needs and nobody wants to write twice.

It is a-la-carte: a project can install it without appstruct and without any
other component. It is not a meta-package and it does not know the others exist
beyond what it declares.

## Surface

`Cache`, `CacheEntry`, `CacheOptions`, `CacheStats`, `LRU`, `createCache`, `estimateBytes`

17 test(s).

## Depends on

- none

## What it refuses to do

- Persistence — a restart loses everything, by design.
- Cross-process sharing — that is `storage` or a real cache server.
- Eviction policies beyond LRU.

## Open work

- **test TTL expiry, eviction order and stats** — One assertion today. `LRU` extends `Cache`; nothing proves it evicts by access rather than insertion.
- **decide what `LRU` adds over `Cache`** — If it is only the name, say so; if it changes eviction, test it.

## Contract

The component contract in [prd-appstruct.md §4](../../labs/prd-appstruct.md)
applies: standalone, declared siblings, clean tarball, dated receipt, tests that
can fail, and a repo's worth of docs. No import of appstruct, ever.
