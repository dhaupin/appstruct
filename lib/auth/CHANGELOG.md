# Changelog

## [Unreleased]

## [0.3.3] - 2026-12-21

The package ships its own docs page, in the tarball and on the site.

- `docs/index.md` states the session id is not the token, and that the
  lockout ends with its window.
- A lockout now ends when `lockoutDuration` does, and the failure count
  resets with it. It was accepted and never consulted, so `isLockedOut`
  stayed true until `clearFailure` - which is a permanent lockout for the
  account it protects, and a denial of service an attacker can aim at a
  named user.

## [0.3.2] - 2026-12-20

- Tokens are compared in constant time, so a matching prefix no longer leaks
  through response timing. Session ids come from `randomBytes`, not
  `Math.random`.

### Fixed

- The published tarball carries `dist/`. The cut before this one shipped without a
  build output, so `npm install @creadev.org/auth` gave a package with no code in
  it. `prepublishOnly` now builds the workspace and runs the suite before any pack.

## [0.3.1] - 2026-05-11

Carried over from the standalone `creadev-auth` repo. That release predates this home, so the entry records the version and the day it shipped, not a written account of it.
