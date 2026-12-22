---
permalink: vant/
layout: default
title: Use with Vant
description: How creadev-security relates to Vant's VAF page, Vant's security chain, and the Creadev QoS package.
nav_order: 8
---

# Use with Vant

Vant is the memory-first agent OS from the same workshop. Its dashboard has a
VAF page that reads a running pod's input-check limits and counters, so the page
answers one question: what limits does this pod enforce right now?

This package supplies the shared input checks those limits are built from. The
same `createFirewall` and sanitizers that a Creadev service calls run in front
of, or beside, a Vant pod.

## Read the live pod view

[Vant VAF](https://brain.creadev.org/vaf) shows a pod's process limits and
counters. It is read-only and needs an admin account with an operator seat.

The [Vant security docs](https://docs.creadev.org/vant/security/) describe the
full gate chain: capabilities, VAF validation, QoS budgets, and escrow.

## Related sites

- [Vant home](https://vant.creadev.org) covers install, memory, agents, and the
  security posture.
- [Vant dashboard](https://brain.creadev.org) is the browser window into a
  running pod.
- [Creadev QoS](https://docs.creadev.org/appstruct/qos/) is the sibling package for retry, timeouts,
  circuit breakers, bulkheads, and throttlers.
- [creadev-security on GitHub](https://github.com/dhaupin/appstruct/tree/main/lib/security)
  holds the source, tests, and releases.
