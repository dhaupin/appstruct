---
permalink: /
layout: default
title: creadev-network docs
description: A fetch with a host allowlist, a private-address refusal, a circuit breaker and a response cache - in that order, before the request leaves.
nav_order: 1
---

# creadev-network docs

`@creadev.org/network` is the fetch a service should use when the URL came from
somewhere it does not control: an allowlist, a refusal of private addresses, a
circuit breaker, retries with backoff, and a cache for `GET`.

```bash
npm install @creadev.org/network
```

The [README](https://github.com/dhaupin/appstruct/tree/main/lib/network#readme)
carries the API table. This page carries the two checks that run before the
request, because they are the reason to use it over `fetch`.

## The two refusals, in order

```typescript
setAllowedDomains(['api.example.com']);
await fetchJson('https://api.example.com/users');   // allowed
await fetchJson('https://api.example.com.evil.test/x'); // refused
await fetchJson('http://169.254.169.254/latest/meta-data/'); // refused
```

1. **A private address is refused first**, and `skipDomainCheck` does not skip
   it. Skipping the name check is not permission to reach the metadata service,
   so `169.254.169.254`, `127.0.0.1`, `[::1]`, `[::ffff:127.0.0.1]` and
   `*.localhost` are all refused however they are spelled. The one escape is
   `allowPrivateHosts: true`, per request, which a caller has to type on purpose.
2. **The allowlist matches names, not strings.** A host passes when it equals a
   listed domain or ends with `.` plus one, so `api.example.com` matches
   `example.com` and `api.example.com.evil.test` matches nothing. An empty
   allowlist allows every host - set it before the first request, not after.

## What happens after the guard

`networkFetch` throws on a non-2xx response rather than returning it, so a
`fetchJson` that resolves has JSON in hand. Retries (default 3, exponential
backoff to a ceiling) and the per-host circuit breaker apply to what threw, and
`getCircuitStatus()` reports the breaker's view.

`GET` responses are cached by URL when the cache is enabled: `cacheGet`,
`cacheSet`, `cacheClear`, `setCacheEnabled`. A cached response is returned without
touching the network, which is why the cache is off for anything whose freshness
matters - `useCache: false` per call, or `setCacheEnabled(false)` globally.

## The rest

`isOnline()` is a hint, not a check: it says the last probe succeeded, and a probe
that succeeded a minute ago does not mean the next request will. `measureLatency`
and `getLatencyStats` sample rather than measure every call. `sleep(ms)` exists so
callers stop writing their own.
