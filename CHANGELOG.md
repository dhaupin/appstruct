# Changelog

All notable changes to appstruct.

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), [SemVer](https://semver.org/).

## [Unreleased]

## [0.1.0] - 2026-12-20

appstruct becomes the manager, and gets a version of its own. The components keep
their own versions and tags; this one moves independently of all of them.

- `appstruct check` — the gate: the layer law over `adapters/`, `connectors/`,
  `services/`, `srv/`, `sidecar/`, and the component contract over `lib/*`.
  It refuses an adapter that imports `node:fs`, a component whose tarball ships
  tests, a component that imports a sibling's `src/`, a declared dependency that
  is never imported, and a README missing a crosslink.
- `appstruct list` — every declared package with the tag it ships under.
- The extension layers exist with their laws written down: adapters translate,
  connectors are the only layer that dials (transport injected), services hold
  state, `srv` assembles, `sidecar` runs code we did not write.
- `schemas/everything.json` — the retired `@creadev.org/framework`, as data.
- The root package is publishable: `bin/appstruct.js`, `schemas/`, docs. It ships
  the manager, never the components.

## [0.0.0]

- Initial site, stamped from the coreforge shell.
