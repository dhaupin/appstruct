# Changelog

## [Unreleased]

## [0.3.4] - 2026-12-28

- Depends on `@creadev.org/qos` `^0.8.0`, which caps a `Retry-After` at one
  hour by default. A patch release, because the range is the whole change and
  the previous one could not resolve the fixed version.

## [0.3.3] - 2026-12-21

The package ships its own docs page, in the tarball and on the site.

- `docs/index.md` states the private-address refusal, and that it runs before
  the allowlist, which the README's API table cannot carry.

### Fixed

- `isPrivateAddress` answered false for the root-qualified spelling
  `http://localhost./`, which resolves to the loopback address, so a trailing
  dot walked past the guard. `isDomainAllowed` reads the same spelling as the
  allowlist entry it names.

## [0.3.2] - 2026-12-20

- A literal loopback, private, link-local or metadata address is refused before
  the request is made, including when it is spelled as IPv4-mapped IPv6
  (`http://[::ffff:127.0.0.1]/`). `allowPrivateHosts` opts back in, and
  `skipDomainCheck` does not skip this check.

### Fixed

- The published tarball carries `dist/`. The cut before this one shipped without a
  build output, so `npm install @creadev.org/network` gave a package with no code in
  it. `prepublishOnly` now builds the workspace and runs the suite before any pack.

## [0.3.1] - 2026-05-11

Carried over from the standalone `creadev-network` repo. That release predates this home, so the entry records the version and the day it shipped, not a written account of it.
