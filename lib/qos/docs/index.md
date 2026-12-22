---
permalink: /
layout: default
title: creadev-qos docs
description: Shared QoS utilities for the Creadev family - retry, timeout, circuit breaking, bulkheads, throttling, and request-scheme helpers.
nav_order: 1
---

# creadev-qos docs

`@creadev.org/qos` is the resilience half of the Creadev libraries. Every
primitive answers the same question in a different way: what does this call do
when the thing it depends on is slow, flaky, or gone?

```bash
npm install @creadev.org/qos
```

The root [README](https://github.com/dhaupin/appstruct/tree/main/lib/qos#readme) carries install
and quick start. These pages carry the contracts: the defaults, the failure
semantics, and the bounds that keep a queue from becoming a denial of service.

| Page | Covers |
|---|---|
| [Retry and circuit breaking]({{ '/qos/retry/' | relative_url }}) | `withRetry`, backoff, `retryable`, `CircuitBreaker` |
| [Timeouts]({{ '/qos/timeout/' | relative_url }}) | `withTimeout`, `timeoutSignal`, `fetchWithTimeout` |
| [qosFetch]({{ '/qos/qos-fetch/' | relative_url }}) | Retry and timeout composed into one fetch |
| [Bulkhead]({{ '/qos/bulkhead/' | relative_url }}) | Concurrency and queue bounds |
| [Throttler]({{ '/qos/throttler/' | relative_url }}) | Calls per window, and the per-wrapper key |
| [isSecureRequest]({{ '/qos/http/' | relative_url }}) | Proxy headers and the scheme hint |
| [Clock]({{ '/qos/clock/' | relative_url }}) | `createClock`, the monotonic source the timers measure on |
| [Use with Vant]({{ '/qos/vant/' | relative_url }}) | The pod QoS page and the contracts it shares with this package |

Defaults are contracts. Changing a default or a failure mode is a release note
item, because a caller that sized a queue against the old bound has a bug
whether or not the type checker noticed.

Part of [Creadev](https://creadev.org). The sibling package is
[Creadev Security](https://docs.creadev.org/appstruct/security/).
