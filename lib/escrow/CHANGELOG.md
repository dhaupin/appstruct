# Changelog

## [Unreleased]

## [0.3.4] - 2026-12-28

- Depends on `@creadev.org/qos` `^0.8.0`, which caps a `Retry-After` at one
  hour by default. A patch release, because the range is the whole change and
  the previous one could not resolve the fixed version.

## [0.3.3] - 2026-12-21

The package ships its own docs page, in the tarball and on the site.

- `docs/index.md` states the order of the checks, and that approvals record
  rather than gate, which the README's API table cannot carry.

## [0.3.2] - 2026-12-20

- `requestApproval` threw `ReferenceError: self is not defined` in Node. It read
  `self.crypto`, which exists in browsers and workers but not in a Node module,
  so every approval request failed before it could return an id. Now
  `globalThis.crypto`, with the `Math.random` fallback unchanged.
- The README documents the methods the class actually has. It listed
  `createEscrow`, `checkQuota`, `reserve` and `release` as module functions; none
  of them were ever exported, and the real surface is the `Escrow` class.

### Fixed

- The published tarball carries `dist/`. The cut before this one shipped without a
  build output, so `npm install @creadev.org/escrow` gave a package with no code in
  it. `prepublishOnly` now builds the workspace and runs the suite before any pack.

## [0.3.1] - 2026-05-11

Carried over from the standalone `creadev-escrow` repo. That release predates this home, so the entry records the version and the day it shipped, not a written account of it.
