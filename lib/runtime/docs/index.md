---
permalink: /
layout: default
title: creadev-runtime docs
description: A scaffold that counts operations and routes them through a sandbox - think and act are placeholders, and the page says so.
nav_order: 1
---

# creadev-runtime docs

`@creadev.org/runtime` is a scaffold: `init()` sets up a
[`Sandbox`](/sandbox/), `think()` and `act()` count an operation and run through
it, and the answers are placeholders.

```bash
npm install @creadev.org/runtime
```

The [README](https://github.com/dhaupin/appstruct/tree/main/lib/runtime#readme)
carries the call list. This page says what the calls return, because the names
promise reasoning and execution and the code does neither.

## What each call actually does

| Call | Returns | Reality |
| --- | --- | --- |
| `init({ maxConcurrent?, agentId? })` | `{ ok: true }` | builds one `Sandbox`; a second call is a no-op, so the first options win. `rateLimit` is accepted and not used |
| `think(query)` | `` `Thought about: ${query}` `` | increments the counter, runs through `sandbox.read` |
| `act(operation)` | `{ success: true }` | increments the counter, runs through `sandbox.write`; the operation is not dispatched |
| `state()` | the operation count, or `null` before `init` |
| `getStatus()` | `{ initialized, uptime, opsCount, sandbox }`, or `{ initialized: false }` before `init` |

`think` and `act` throw if `init()` has not run. That, the counter, and the
sandbox wiring are the whole implementation: there is no model, no planner, no
tool dispatch.

## Why it is here

It is the shape a runtime takes once one exists - initialise, route a read, route
a write, account for both - with the parts that need decisions left as the
placeholders they are. Building on it means replacing the two bodies, not
learning an API you will throw away.

If you need the sandbox and the accounting without the pretence, use
[`@creadev.org/sandbox`](/sandbox/) directly; it is the real part.
