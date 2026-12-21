# Changelog

## [Unreleased]

## [0.3.2] - 2026-12-20

- Tokens are compared in constant time, so a matching prefix no longer leaks
  through response timing. Session ids come from `randomBytes`, not
  `Math.random`.

## [0.3.1] - 2026-05-11

Carried over from the standalone `creadev-auth` repo. That release predates this home, so the entry records the version and the day it shipped, not a written account of it.
