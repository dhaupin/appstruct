# Changelog

## [Unreleased]

## [0.5.1] - 2026-12-28

- Depends on `@creadev.org/qos` `^0.8.0`, which caps a `Retry-After` at one
  hour by default. A patch release, because the range is the whole change and
  the previous one could not resolve the fixed version.

## [0.5.0] - 2026-12-22

Stale is not dead. The takeover rule took a lock from a holder that was slow
rather than gone, and the fix is vant's, ported with its measurements.

- `graceMs` (default 2000) is added: takeover waits `staleMs + graceMs`, so a body
  that outlives `staleMs` keeps its lock. `graceMs: 0` restores the old instant
  takeover. The trade is documented: a longer grace is a longer wait after a
  `SIGKILL`, a shorter one is two writers.
- Creation is atomic with its content. The record goes to a temp file, is fsynced,
  closed in a `finally`, and hard-linked into place, so a crash between create and
  write can no longer leave an empty lock file, and a failed write no longer leaks
  the descriptor. Filesystems that refuse hard links fall back to the exclusive
  create.
- A zero-byte lock file, which this module cannot produce, is now recovered after
  one second rather than the full window. An empty file written a moment ago is
  still treated as live, because another tool may be mid-write.
- Takeover renames the file aside and proves it removed the file it judged, by
  inode. Unlinking by path could remove a peer's lock that landed between the check
  and the unlink.

The pid probe stays, and the header says why: here it can only take a lock
earlier, never refuse one, so vant's reason for removing it does not apply.

Additive: `graceMs` is optional and the default only lengthens the takeover wait.

## [0.4.1] - 2026-12-21

The package ships its own docs page, in the tarball and on the site.

- `docs/index.md` states which lock belongs to which contender, which the
  README's API table cannot carry.

## [0.4.0] - 2026-12-21

A lock that other processes can see.

- `acquireFileLock`: an O_EXCL lock file carrying `{ pid, host, created, nonce }`,
  with `staleMs` (dead-holder or age), `timeoutMs`, and `retryMs`.
- `LockBusyError` reports `code: 'LOCK_BUSY'` and the record the file held, so the
  caller can name the pid that is in the way.
- `release()` is nonce-checked: it removes the file only if this handle still owns
  it, so a late release cannot delete a lock someone else took after a stale break.
- A pid from another host is never used to break a lock; only age applies there.
- An unreadable lock file is judged by mtime, so a garbage file is not permanent.
- One `process.once('exit')` listener for every held lock, not one per lock.
- `Lock`'s token is now 16 CSPRNG bytes instead of `Math.random()`, which is a
  recoverable-state PRNG and had no business guarding a mutual-exclusion token.

### Fixed

- The published tarball carries `dist/`. The cut before this one shipped without a
  build output, so `npm install @creadev.org/lock` gave a package with no code in
  it. `prepublishOnly` now builds the workspace and runs the suite before any pack.

## [0.3.1] - 2026-05-11

Carried over from the standalone `creadev-lock` repo. That release predates this home, so the entry records the version and the day it shipped, not a written account of it.
