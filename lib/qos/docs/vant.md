---
permalink: vant/
layout: default
title: Use with Vant
description: How creadev-qos relates to Vant's QoS layer and where to see pod limits and circuit state.
nav_order: 8
---

# Use with Vant

Vant is the memory-first agent OS from the same Creadev workshop. Its pod uses a
quality-of-service layer to bound input size, concurrency, and upstream failures
before an operation touches state.

`@creadev.org/qos` packages the same primitives as standalone utilities, so a
sibling service can use identical retry, timeout, circuit-breaker, bulkhead,
and throttling contracts without running a pod.

## Where to look in Vant

- [Vant dashboard QoS page](https://brain.creadev.org/qos): live pod limits,
  active operation count, circuit breaker state, and timeout settings. The page
  is read-only and needs an operator seat.
- [Vant QoS documentation](https://docs.creadev.org/vant/operations/qos): the
  pod's rate limits, timeouts, and circuit-breaker behavior.
- [Vant home](https://vant.creadev.org): the project landing and quick start.
- [Vant source](https://github.com/dhaupin/vant): the pod implementation and
  dashboard.

## The same contracts, without a pod

The Vant QoS page is a read-only view of a running pod. This library is the
reusable implementation for services that want the same behavior without one,
and the contracts match: bounded attempts, explicit timeouts, a circuit that
opens after repeated failures, and load shedding that never queues without a
bound.

The companion package, [Creadev Security](https://docs.creadev.org/appstruct/security/),
covers input checks, sanitizers, rate limiting, CORS, and validation.
