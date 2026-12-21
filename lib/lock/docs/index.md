---
permalink: /
layout: default
title: creadev-lock docs
description: A per-agent mutex inside one process, and a lock file for when the contenders are processes - each with what it does and does not prove.
nav_order: 1
---

# creadev-lock docs

`@creadev.org/lock` ships two locks because there are two problems. `Lock` is a
`Map`: it coordinates callers inside one process. `acquireFileLock` is a file: it
coordinates processes. Using the wrong one is the mistake this page exists to
prevent.

```bash
npm install @creadev.org/lock
```

The [README](https://github.com/dhaupin/appstruct/tree/main/lib/lock#readme)
carries both APIs in full. This page carries the choice between them.

## Which one

| Contenders | Use | What it proves |
| --- | --- | --- |
| Two requests, two agents, one process | `Lock` | that this process has one holder at a time |
| Two CLIs, a cron run overlapping the last | `acquireFileLock` | that the file was created atomically |

Two CLIs pointed at the same directory, or a cron run overlapping the one before
it, both hold "the lock" and both proceed if the lock is a `Lock`. That is not a
bug in `Lock`; it is the wrong tool for the contender. There is no global `Lock`
to reach for - `acquire` and `release` are methods - because a lock only means
something inside the process that holds it.

## `Lock`

`acquire(agentId, timeoutMs?)` returns `{ success, token?, reason? }`. It refuses
while the agent holds a live lock and honours `maxAcquiresPerMinute` (default 10),
so a retry loop cannot spin. `release(agentId, token)` accepts only the holder's
token. `isLocked` is expiry-aware; `forceRelease` and `clear` break a lock
regardless of token, which is an operator tool and not a request path.

## `acquireFileLock`

The file proves exactly one thing: that creation was atomic, because
`open(path, 'wx')` is one syscall and two writers cannot both succeed.

It does **not** prove the holder is alive. A record older than `staleMs`, or one
naming a dead pid **on this host**, is treated as abandoned and broken. A pid from
another host proves nothing - process tables are not shared - so a cross-host lock
breaks on age only, never on liveness. Set `staleMs` from how long a run can
legitimately take, not from how long you are willing to wait.

`release()` removes the file only if it still holds this handle's nonce. After a
stale break the file belongs to whoever took it next, and a late `release()` from
the old holder must not delete their lock. One `process.once('exit')` listener
covers every lock the process holds, so a clean exit releases without a listener
leak; `SIGKILL` bypasses it, which is why `staleMs` is the guarantee and the hook
is only a convenience.

```typescript
let lock;
try {
  lock = await acquireFileLock({ path: '/var/run/appeals/run.lock', staleMs: 30_000, timeoutMs: 5_000 });
} catch (error) {
  if (error instanceof LockBusyError) {
    console.error(`another run is in progress: pid ${error.owner?.pid}`);
    process.exit(1);
  }
  throw error;
}
try {
  await run();
} finally {
  lock.release();
}
```
