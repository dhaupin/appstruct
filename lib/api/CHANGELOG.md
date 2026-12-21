# Changelog

## [Unreleased]

## [0.3.6] - 2026-12-21

### Fixed

- A request that threw left its abort timer armed for the rest of the timeout,
  so a long-lived client accumulated one timer per attempt and a process that
  had finished its work could not exit until the last one fired.

## [0.3.5] - 2026-12-21

### Fixed

- A re-cut, with no change to the package. 0.3.4 shipped this code, and the
  ladder that judged it asked the registry about the monorepo's own
  `appstruct@1.0.0` instead of the package being cut, so it reported a 404 on a
  tarball that was correct. The tree now pins the coreforge that takes the
  package identity from the lane, and 0.3.5 is the cut that proves the ladder.

## [0.3.4] - 2026-12-21

### Added

- A CommonJS build. `require('@creadev.org/api')` used to throw
  `ERR_PACKAGE_PATH_NOT_EXPORTED`: the exports map named only an `import`
  condition, so a CJS consumer could not load the package at all. The tarball now
  carries `dist/cjs/` beside `dist/`, the same shape qos and security ship.

## [0.3.3] - 2026-12-21

The package ships its own docs page, in the tarball and on the site.

- `docs/index.md` states what comes back and what gets retried, which the
  README's API table cannot carry.

## [0.3.2] - 2026-12-21

Released from the appstruct monorepo, which is now this package's home.

### Fixed

- The published tarball carries `dist/`. The cut before this one shipped without a
  build output, so `npm install @creadev.org/api` gave a package with no code in
  it. `prepublishOnly` now builds the workspace and runs the suite before any pack.

## [0.3.1] - 2026-05-11

Carried over from the standalone `creadev-api` repo. That release predates this home, so the entry records the version and the day it shipped, not a written account of it.
