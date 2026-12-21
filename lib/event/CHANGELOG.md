# Changelog

## [Unreleased]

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

## [0.3.1] - 2026-05-11

Carried over from the standalone `creadev-event` repo. That release predates this home, so the entry records the version and the day it shipped, not a written account of it.
