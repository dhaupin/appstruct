---
nav_order: 1
permalink: discussions/announcing-v0.1.0/
layout: default
title: Announcing appstruct v0.1.0
description: appstruct v0.1.0 - the manager. The components keep their own versions; this release adds the gate that keeps them honest.
version: 0.1.0
---

# Announcing appstruct v0.1.0

appstruct is the manager for the Creadev runtime components. v0.1.0 is the first
release with a version of its own, and the first with a gate.

```bash
npx appstruct@0.1.0 check
```

## Two products, two clocks

The components under `@creadev.org/*` ship on their own tags
(`@creadev.org/cache@0.3.1`). appstruct ships on `v<version>`. Bumping one
component does not touch appstruct, and bumping appstruct does not touch a
component. The publish lane resolves a tag to exactly one package and refuses a
tag that names two.

## What landed

**The gate.** `appstruct check` enforces the layer law over `adapters/`,
`connectors/`, `services/`, `srv/` and `sidecar/`, and the component contract
over `lib/*`. It refuses an adapter that imports `node:fs`, a component whose
tarball ships tests, a component that imports a sibling's `src/`, a declared
dependency that is never imported, and a README missing a crosslink.

**The layers exist, with their laws written down.** Adapters translate and hold
nothing. Connectors are the only layer that dials, and they take their transport
injected. Services hold state across events. `srv` assembles. `sidecar` runs code
we did not write, out of process, over stdio by default or loopback HTTP when a
host wants to observe it.

**`framework` is retired.** It was a namespace umbrella re-exporting fifteen
packages, and it could not compile: `get`, `getStatus`, `withRetry`,
`withTimeout` and `CircuitBreaker` each collide across two components. Its whole
value now lives in `schemas/everything.json`, as data, where a namespace is
declared instead of compiled.

**`appstruct list`** prints every declared package, its version and the tag it
ships under.

## Verification

- `npm run test:units` 139 pass across 16 files.
- `npm run release:check` 16/16 packages ready to tag.
- `appstruct check` PASS (15 components, 1 schema).
- `coreforge check --all` 40 gates, 0 failed.
