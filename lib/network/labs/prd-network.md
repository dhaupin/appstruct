# PRD — @creadev.org/network

Status: 0.3.3 · 2026-12-21 · lane `NETWORK`
Parent: [prd-appstruct.md](../../labs/prd-appstruct.md) · Tasks: [NETWORK.md](../../labs/tasks/NETWORK.md)

## What it is for

Fetch with a host allowlist, a circuit breaker, a response cache and latency sampling. The egress edge.

It is a-la-carte: a project can install it without appstruct and without any
other component. It is not a meta-package and it does not know the others exist
beyond what it declares.

## Surface

`CONFIG`, `CircuitBreaker`, `CircuitStatus`, `FetchOptions`, `LatencyStats`, `NetworkConfig`, `NetworkStatus`, `cacheClear`, `cacheGet`, `cacheSet`, `checkOnline`, `clear`, `fetchJson`, `fetchJsonWithRetry`, `fetchText`, `fetchWithRetry`, `getAllowedDomains`, `getCircuitStatus`, `getLatency`, `getLatencyStats`, `getStatus`, `isCacheEnabled`, `isDomainAllowed`, `isExpired`, `isOnline`, `isPrivateAddress`, `measureLatency`, `network`, `networkFetch`, `online`, `setAllowedDomains`, `setCacheEnabled`, `setOnline`, `sleep`, `withRetry`, `withTimeout`

11 test(s).

## Depends on

- `@creadev.org/qos`

## What it refuses to do

- A browser shim — it uses the platform `fetch`.
- Retry policy of its own — `fetchWithRetry` wraps `qos`.
- Being optional: an empty allowlist allows every host, so callers must set one.

## Open work

- **test the allowlist** — Two assertions over thirty-five exports. The allowlist is a security boundary and is untested.
- **decide whether an empty allowlist should allow or refuse** — It allows every host today. Fail-open is a choice; it should be a stated one.

## Contract

The component contract in [prd-appstruct.md §4](../../labs/prd-appstruct.md)
applies: standalone, declared siblings, clean tarball, dated receipt, tests that
can fail, and a repo's worth of docs. No import of appstruct, ever.
