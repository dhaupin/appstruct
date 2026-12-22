# Changelog

All notable changes to appstruct.

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), [SemVer](https://semver.org/).

## [Unreleased]

## [1.0.0] - 2026-12-21

The components are published, documented and cut from one lane.

### Added

- A docs page for all eighteen components, owned by the package
  (`lib/<name>/docs/index.md`) and projected by `coreforge sync`. db, payments
  and tasks went first - the three the README table had lost - then api, auth,
  cache, config, encrypt, escrow, event, lock, network, runtime, sandbox, server
  and storage. Each page states what the README's API table cannot: what a call
  refuses, what it retries, what it does not persist, and which option does
  nothing. The pages ship in the tarball, so the npm page and the site agree.
- Every package README carries the same link bar - Creadev, the appstruct site,
  its own docs page, its npm page, appstruct on npm, and the source - so a
  component found on npm reaches the docs in one click.
- A tag trigger on the publish lane: `v<version>` cuts the root package and
  `<name>@<version>` cuts a component, one tag per package.

### Fixed

- `@creadev.org/auth`: a lockout now ends when `lockoutDuration` does, and the
  failure count resets with it. The option was accepted and never consulted, so
  `isLockedOut` stayed true until `clearFailure` - a permanent lockout for the
  account it protects, and a denial of service an attacker can aim at a user.

### Fixed

- The published CLI answered a raw `ENOENT` for `check`, `list` and `readme`:
  they read `site.config.js` and `lib/`, and the tarball carries neither. They
  now name what is missing and the fix, exit 1, and `--version` answers from the
  package's own manifest. Found by packing 1.0.0 and running it from the tarball
  - the one check a source checkout cannot do.

### Known limits

- `@creadev.org/escrow`: `execute` refuses every operation on `approvalRequired`
  and never consults the approval records, so an approval cannot unlock it;
  `creditMode` and `holdTimeout` are accepted and never read. Documented on the
  package's own page rather than fixed, because the fix is a decision about what
  an approval should be scoped to.
- `@creadev.org/runtime` and `@creadev.org/server` are scaffolds: `think` and
  `act` are placeholders, and `listen()` opens no port. Both pages say so.

## [0.9.0] - 2026-12-21

The manager gets a version the components can point at, and the README stops
being a claim nobody re-derives.

### Added

- `appstruct readme` renders the README's package table and version sample from
  the declared packages, and `appstruct check` refuses a stale one. The table
  had drifted to fifteen rows of eighteen, and its docs links pointed at pages
  no package ships; both are now facts the gate re-derives.

- `@creadev.org/tasks` - the task store format and its rules: one file per lane
  (`labs/tasks/<LANE>.md`), a dated log (`labs/tasks/log/<date>.md`), keys minted
  at allocation, and a validator that catches what a per-file check cannot (a
  duplicate key, one number in two lanes, a report citing a task nobody
  allocated). `creadev-tasks check|mint|index|migrate`.
- `appstruct check` now holds the task store to that contract.

### Changed

- Tasks moved out of one `labs/TASKS.md` and out of every
  `lib/<name>/labs/TASKS.md` into `labs/tasks/`, one file per lane, with the
  notes columns carried into `labs/tasks/log/<date>.md`. A shared status cell was
  the file every branch conflicted on; a lane file is edited by one line of work.
- `scripts/task_ids.py` is retired in favour of `creadev-tasks`. Its checks moved
  with it, and the per-file blind spot did not.

## [0.1.0] - 2026-12-20

appstruct becomes the manager, and gets a version of its own. The components keep
their own versions and tags; this one moves independently of all of them.

- `appstruct check` — the gate: the layer law over `adapters/`, `connectors/`,
  `services/`, `srv/`, `sidecar/`, and the component contract over `lib/*`.
  It refuses an adapter that imports `node:fs`, a component whose tarball ships
  tests, a component that imports a sibling's `src/`, a declared dependency that
  is never imported, and a README missing a crosslink.
- `appstruct list` — every declared package with the tag it ships under.
- `appstruct resolve` — a schema into namespaces, `--imports` for the line per
  namespace. Backed by `services/resolver.js`, which is pure: it reads nothing,
  so it obeys the layer law and its hostile cases are testable without a disk.
  It refuses a missing `as`, a namespace bound twice, a component composed
  twice, an `as` that cannot be bound, an unknown key, an uninstalled or
  unbuilt component, and a `bind` naming a namespace the schema never declared.
  `check` runs the structural half, so a broken schema fails CI.
- The extension layers exist with their laws written down: adapters translate,
  connectors are the only layer that dials (transport injected), services hold
  state, `srv` assembles, `sidecar` runs code we did not write.
- `schemas/everything.json` — the retired `@creadev.org/framework`, as data.
- The sidecar speaks one protocol on two transports: `sidecar/stdio.js`
  (default, streams injected, serial, drains before closing) and
  `sidecar/http.js` (loopback only, ephemeral port, optional bearer token,
  `GET /health`). JSON-RPC 2.0, newline-framed, 1 MiB ceiling, `-32603` without
  a stack. `sidecar/client.js` spawns and reaps; the child dies with the host.
- The root package is publishable: `bin/appstruct.js`, `schemas/`, docs. It ships
  the manager, never the components.

## [0.0.0]

- Initial site, stamped from the coreforge shell.
