# Changelog

## [Unreleased]

### Fixed

- A journal opened on a file whose last line was torn by a killed process welded
  its next event onto that partial line, turning the one artifact the format
  tolerates into the corrupt line it refuses. The boundary is repaired before the
  first write: completed when the tail is a whole event that lost only its
  newline, dropped when the write never finished. The sequence stays continuous.

## [0.4.1] - 2026-12-21

The package ships its own docs page, in the tarball and on the site.

- `docs/index.md` states when the emitter is the wrong shape and the journal
  is the right one, which the README's API table cannot carry.

## [0.4.0] - 2026-12-21

A sink that survives the process.

- `createJournal({ path })`: an append-only JSONL file, one `writeSync` per
  event, with a per-file sequence number that continues across instances so a
  consumer can resume from its checkpoint.
- `read({ from?, strict? })` returns `{ events, torn, skipped }`. A torn final
  line - the normal artifact of a process killed mid-write - is reported and
  skipped; a bad line anywhere else throws `JournalCorruptError`.
- `append` serialises before writing, so an unserialisable value leaves no
  partial line behind.
- `Queue` ids are 12 CSPRNG bytes instead of `Math.random()`, which collides at
  scale and is predictable by anything that can submit a job.

### Fixed

- The published tarball carries `dist/`. The cut before this one shipped without a
  build output, so `npm install @creadev.org/event` gave a package with no code in
  it. `prepublishOnly` now builds the workspace and runs the suite before any pack.

## [0.3.1] - 2026-05-11

Carried over from the standalone `creadev-event` repo. That release predates this home, so the entry records the version and the day it shipped, not a written account of it.
