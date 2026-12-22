# Changelog

## [Unreleased]

## [0.4.2] - 2026-12-22

- `encrypt()` no longer builds its base64 with `String.fromCharCode(...combined)`.
  A spread passes one argument per byte, so a multi-megabyte payload threw
  `RangeError: Maximum call stack size exceeded`. The conversion now goes
  through the chunked helper `seal()` already used. The wire format is
  unchanged: standard base64 of salt, iv, ciphertext and tag.

## [0.4.1] - 2026-12-21

The package ships its own docs page, in the tarball and on the site.

- `docs/index.md` states why to seal rather than encrypt, which the README's
  API table cannot carry.

## [0.4.0] - 2026-12-21

- `seal` and `open`: a versioned ciphertext envelope, `enc.v2.<header>.<ciphertext>`.
  The header records the version, algorithm, key id, IV and KDF work factor, so
  raising the iteration count no longer orphans existing data and a key can be
  rotated by adding one to the ring.
- The header is authenticated as AES-GCM additional data, so a flipped byte in
  it fails decryption rather than changing how decryption is attempted.
- `aad` binds caller context into the tag; a mismatch is refused before deriving.
- A per-key nonce budget (default 2^31 per process) refuses further seals rather
  than drifting toward a 96-bit collision. `setNonceBudget` and `nonceUsage`
  are the controls.
- Boundaries are read, not ignored: unknown header fields, unknown versions,
  out-of-range work factors and short salts are all refused.
- `btoa` is fed in chunks, so a megabyte no longer hits the argument-count limit.
- `encrypt`/`decrypt` are unchanged; `open` refuses their output rather than
  guessing at a format with no version.

### Fixed

- The published tarball carries `dist/`. The cut before this one shipped without a
  build output, so `npm install @creadev.org/encrypt` gave a package with no code in
  it. `prepublishOnly` now builds the workspace and runs the suite before any pack.

## [0.3.1] - 2026-05-11

Carried over from the standalone `creadev-encrypt` repo. That release predates this home, so the entry records the version and the day it shipped, not a written account of it.
