# @creadev.org/lock

> A per-agent mutex with expiring tokens.

[Creadev](https://creadev.org) · [appstruct](https://appstruct.creadev.org) · [docs](https://docs.creadev.org/appstruct/lock/) · [npm](https://www.npmjs.com/package/@creadev.org/lock) · [source](https://github.com/dhaupin/appstruct/tree/main/lib/lock)

[![npm](https://img.shields.io/npm/v/@creadev.org/lock)](https://www.npmjs.com/package/@creadev.org/lock)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

## Install

```bash
npm install @creadev.org/lock
```

## Usage

```typescript
import { Lock } from '@creadev.org/lock';

const lock = new Lock({ defaultTimeoutMs: 60_000, maxAcquiresPerMinute: 10 });
const { success, token } = lock.acquire('agent-1');
if (success) lock.release('agent-1', token!);
```

`acquire` and `release` are methods, not module functions. A lock only means
something inside one process, so there is no global one to reach for.

## API

| Member | Description |
|---|---|
| `new Lock(options?)` | `{ defaultTimeoutMs = 3600000, maxAcquiresPerMinute = 10 }` |
| `acquire(agentId, timeoutMs?)` | `{ success, token?, reason? }`; refuses while held, honours the per-agent rate limit |
| `release(agentId, token)` | Only the holder's token releases it |
| `isLocked(agentId)` | Expiry-aware |
| `getLock(agentId)` | `{ token, agentId, acquired, expires }` or `null` |
| `forceRelease(agentId)`, `clear()` | Break a lock regardless of token |
| `getStatus()` | `{ locks, uptime }` |

`Lock` is a `Map`. It coordinates callers inside one process and nothing else:
two CLIs pointed at the same directory, or a cron run overlapping the one before
it, both hold "the lock" and both proceed. That is not a bug in `Lock`, it is the
wrong tool when the contender is another process.

### FileLock

A lock file, for when the contenders are processes:

```typescript
import { acquireFileLock, LockBusyError } from '@creadev.org/lock';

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

| Member | Description |
|---|---|
| `acquireFileLock({ path, staleMs?, graceMs?, timeoutMs?, retryMs? })` | Take the lock, wait, or throw `LockBusyError` |
| `handle.release()` | Remove it if this handle still owns it; `false` otherwise |
| `handle.owner` | `{ pid, host, created, nonce }` as written to the file |
| `LockBusyError` | `code: 'LOCK_BUSY'`, `owner` is the record the file held |

**What the file proves.** That the creation was atomic: the record is written to a
temp file, fsynced and hard-linked into place, so a contender sees either no file
or a complete one. That is the whole lock.

**What it does not prove.** That the holder is alive. A record older than
`staleMs + graceMs`, or naming a dead pid **on this host**, is treated as abandoned
and broken. A pid from another host proves nothing — process tables are not shared
— so a cross-host lock never breaks on liveness, only on age.

**Stale is not dead.** Takeover waits `staleMs + graceMs` (`graceMs` defaults to
2000 ms; `0` restores the old instant takeover). Without the grace, a body that
outlived `staleMs` was entered alongside — measured at 1200 ms of work against a
300 ms stale window, the contender wrote at ~614 ms and both writers believed they
held the lock. An empty lock file, which this module cannot produce, is recovered
after one second instead of the full window.

**Nonce-checked release.** `release()` removes the file only if it still holds
this handle's nonce. After a stale break, the file belongs to whoever took it
next, and a late `release()` from the old holder must not delete their lock.

**Exit hook.** One `process.once('exit')` listener covers every lock the process
holds, so a clean exit releases without a listener leak. `SIGKILL` bypasses it
entirely — `staleMs` is the guarantee, the hook is a convenience.

## License

MIT
