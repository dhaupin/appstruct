# Changelog

## [Unreleased]

## [0.3.3] - 2026-12-21

The package ships its own docs page, in the tarball and on the site.

- `docs/index.md` states the bulkhead and the quota, and the option that does
  nothing, which the README's API table cannot carry.

## [0.3.2] - 2026-12-21

Released from the appstruct monorepo, which is now this package's home.

### Fixed

- The published tarball carries `dist/`. The cut before this one shipped without a
  build output, so `npm install @creadev.org/sandbox` gave a package with no code in
  it. `prepublishOnly` now builds the workspace and runs the suite before any pack.

## [0.3.1] - 2026-05-11

Carried over from the standalone `creadev-sandbox` repo. That release predates this home, so the entry records the version and the day it shipped, not a written account of it.
