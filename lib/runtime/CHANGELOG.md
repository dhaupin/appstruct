# Changelog

## [0.3.1] - 2026-12-20

First release.

- `init`, `think`, `act`, `state`, `isInitialized` and `getStatus`, over a
  sandbox that does the reading and writing.
- Dropped the `Framework` field from the runtime state: it was constructed and
  never read, and holding it made framework and runtime import each other, which
  is why neither package could ever be built.
- The one dependency it uses, `@creadev.org/sandbox`, is declared.
