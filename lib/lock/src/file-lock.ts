/**
 * A lock that other processes can see.
 *
 * `Lock` is a Map: it coordinates callers inside one process and nothing else.
 * Two CLIs pointed at the same directory, or a cron job overlapping the run
 * before it, both win that lock and both proceed. The filesystem is the shared
 * thing those processes already have, so this is a lock file arbitrated by an
 * atomic create.
 *
 * WHAT THE FILE PROVES:
 * That the creation was atomic. The record is written to a temp file, fsynced,
 * closed and hard-linked into place, so a contender either sees no file or sees
 * a complete one. `link` and `open(..., 'wx')` arbitrate the same way: one
 * caller wins, everyone else gets EEXIST.
 *
 * WHAT IT DOES NOT PROVE:
 * That the holder is alive. A record naming a dead pid on this host, or one
 * older than `staleMs + graceMs`, is treated as abandoned and broken. A
 * SIGKILLed holder is exactly that case, which is why the age is the guarantee
 * and the exit hook is only a convenience.
 *
 * WHY STALE IS NOT ENOUGH (stale is not dead):
 * Takeover used to fire the moment a lock passed `staleMs`, so a holder whose
 * body outlived that window was entered alongside. Measured on vant's copy of
 * this rule: `staleMs: 300` with a 1200 ms body, the contender took the lock at
 * ~614 ms and wrote. No crash, no error, a silent lost update - both writers
 * believed they held it. Takeover now waits `staleMs + graceMs`, so a slow but
 * alive body keeps its lock through the window a write plausibly needs.
 *
 * The cost is the other direction: a SIGKILLed holder is reclaimed `graceMs`
 * later than before. That is bounded and predictable, and it is the trade this
 * module chooses. `graceMs: 0` restores the old instant takeover for a caller
 * that would rather have two writers than a two-second wait.
 *
 * The pid probe stays, unlike vant's copy, because here it can only take a lock
 * earlier, never refuse one: a dead holder on this host is reclaimed at once,
 * and a lock that merely looks old waits out the grace. Vant removed the probe
 * because its callers fail closed on "held", so a live peer's lockfile turned a
 * correct save into a refusal. Nothing here refuses on a pid.
 */

import {
  closeSync,
  fsyncSync,
  linkSync,
  openSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeSync,
} from 'node:fs';
import { hostname } from 'node:os';
import { randomBytes } from 'node:crypto';

export interface FileLockOwner {
  pid: number;
  host: string;
  /** Wall-clock ms at which the lock was taken. */
  created: number;
  /** Random per acquisition; release only removes a file that still matches. */
  nonce: string;
}

export interface FileLockOptions {
  /** The lock file. Its parent directory must exist. */
  path: string;
  /** Age after which a lock is abandoned (default: 30000 ms). */
  staleMs?: number;
  /**
   * Extra wait past `staleMs` before takeover (default: 2000 ms; 0 takes over
   * the instant a lock looks stale). See "stale is not dead" above.
   */
  graceMs?: number;
  /** How long to keep trying before giving up (default: 5000 ms; 0 = one pass). */
  timeoutMs?: number;
  /** Gap between attempts (default: 50 ms). */
  retryMs?: number;
  /** Liveness probe, injectable for tests. Defaults to `kill(pid, 0)`. */
  isProcessAlive?: (pid: number) => boolean;
  /** Clock, injectable for tests. Defaults to `Date.now`. */
  now?: () => number;
  /** Register a process-exit hook that releases (default: true). */
  releaseOnExit?: boolean;
}

export interface FileLockHandle {
  readonly path: string;
  readonly owner: FileLockOwner;
  /** Remove the lock if this handle still owns it. Safe to call twice. */
  release(): boolean;
}

/** Someone else holds the lock. `owner` is what the file said, when readable. */
export class LockBusyError extends Error {
  readonly code = 'LOCK_BUSY';
  constructor(readonly path: string, readonly owner: FileLockOwner | null) {
    super(
      owner
        ? `lock busy: ${path} held by pid ${owner.pid} on ${owner.host} since ${new Date(owner.created).toISOString()}`
        : `lock busy: ${path}`,
    );
    this.name = 'LockBusyError';
  }
}

/**
 * A zero-byte lock file carries no owner. This module cannot produce one -
 * creation is atomic with its content - so an empty file is a torn leftover
 * from an older writer or another tool, and blocking peers for the full window
 * over it is pure outage. One second is long enough that it cannot be a live
 * writer of ours, and short enough to be invisible.
 */
const EMPTY_LOCK_RECOVER_MS = 1_000;

const held = new Set<FileLockHandle>();
let exitHookInstalled = false;

function installExitHook(): void {
  if (exitHookInstalled) return;
  exitHookInstalled = true;
  // One listener for every lock this process holds, not one per lock.
  process.once('exit', () => {
    for (const handle of held) {
      try {
        handle.release();
      } catch {
        // Exiting: a failed cleanup must not change the exit code.
      }
    }
  });
}

function defaultIsProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM means the process exists and belongs to someone else.
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

function readOwner(path: string): FileLockOwner | null {
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as Partial<FileLockOwner>;
    if (typeof parsed.pid !== 'number' || typeof parsed.created !== 'number' || typeof parsed.host !== 'string') {
      return null;
    }
    return {
      pid: parsed.pid,
      host: parsed.host,
      created: parsed.created,
      nonce: typeof parsed.nonce === 'string' ? parsed.nonce : '',
    };
  } catch {
    return null;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

interface Verdict {
  /** The inode judged abandoned. Takeover only ever removes this one. */
  readonly ino: number;
  readonly kind: 'dead' | 'stale' | 'empty';
}

/**
 * Write the record and publish it in one atomic step.
 *
 * `openSync(path, 'wx')` then `writeSync` has a visible empty window and leaks
 * the descriptor when the write throws. Instead the record goes to a unique
 * temp file, is fsynced, and is hard-linked into place: the link is the
 * arbitration and a reader can never observe a bodyless lock. A filesystem that
 * refuses hard links (some network and overlay mounts) falls back to the
 * exclusive create, with the close in a `finally` so a failed write cannot leak
 * the descriptor.
 *
 * Returns false when another caller holds the lock, and throws on anything
 * else: an unusable directory is not contention.
 */
function createLockFile(path: string, body: string): boolean {
  const temp = `${path}.tmp-${process.pid}-${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`;
  let fd: number | null = null;
  try {
    fd = openSync(temp, 'wx', 0o600);
    try {
      writeSync(fd, body);
      try {
        fsyncSync(fd);
      } catch {
        // fsync is unsupported on some filesystems; the bytes are written.
      }
    } finally {
      closeSync(fd);
      fd = null;
    }

    try {
      linkSync(temp, path);
      return true;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'EEXIST') return false;
      if (code !== 'EPERM' && code !== 'EXDEV' && code !== 'ENOTSUP' && code !== 'EOPNOTSUPP') throw error;
      let fallback: number;
      try {
        fallback = openSync(path, 'wx', 0o600);
      } catch (nested) {
        if ((nested as NodeJS.ErrnoException).code === 'EEXIST') return false;
        throw nested;
      }
      try {
        writeSync(fallback, body);
      } finally {
        closeSync(fallback);
      }
      return true;
    }
  } finally {
    if (fd !== null) {
      try {
        closeSync(fd);
      } catch {
        // Already closed.
      }
    }
    try {
      unlinkSync(temp);
    } catch {
      // Never created, or already gone.
    }
  }
}

/**
 * Take the lock, or wait for it, or throw `LockBusyError` once `timeoutMs` is spent.
 */
export async function acquireFileLock(options: FileLockOptions): Promise<FileLockHandle> {
  const path = options.path;
  const staleMs = options.staleMs ?? 30_000;
  const graceMs = options.graceMs ?? 2_000;
  const timeoutMs = options.timeoutMs ?? 5_000;
  const retryMs = options.retryMs ?? 50;
  const isAlive = options.isProcessAlive ?? defaultIsProcessAlive;
  const now = options.now ?? Date.now;
  const releaseOnExit = options.releaseOnExit ?? true;

  if (typeof path !== 'string' || path.length === 0) throw new Error('lock: path is required');
  if (!Number.isFinite(staleMs) || staleMs < 0) throw new Error('lock: staleMs must be >= 0');
  if (!Number.isFinite(graceMs) || graceMs < 0) throw new Error('lock: graceMs must be >= 0');
  if (!Number.isFinite(timeoutMs) || timeoutMs < 0) throw new Error('lock: timeoutMs must be >= 0');
  if (!Number.isFinite(retryMs) || retryMs <= 0) throw new Error('lock: retryMs must be > 0');

  const staleAfterMs = staleMs + graceMs;
  const deadline = now() + timeoutMs;
  const owner: FileLockOwner = {
    pid: process.pid,
    host: hostname(),
    created: now(),
    nonce: randomBytes(12).toString('base64url'),
  };
  const body = JSON.stringify(owner);

  const buildHandle = (): FileLockHandle => {
    let released = false;
    const handle: FileLockHandle = {
      path,
      owner,
      release(): boolean {
        if (released) return false;
        released = true;
        held.delete(handle);
        // Only remove the file if it is still the one this handle wrote: after
        // a stale break the nonce belongs to whoever took it next.
        const current = readOwner(path);
        if (!current || current.nonce !== owner.nonce) return false;
        try {
          unlinkSync(path);
          return true;
        } catch {
          return false;
        }
      },
    };
    held.add(handle);
    if (releaseOnExit) installExitHook();
    return handle;
  };

  /**
   * Is the file at `target` abandoned, and if so which one is it? The inode is
   * carried out so takeover can prove it removed the file it judged rather than
   * a live peer's lock that landed in between.
   */
  const judge = (target: string): Verdict | null => {
    let stat;
    try {
      stat = statSync(target);
    } catch {
      return null;
    }
    if (!stat.isFile()) return null;

    const current = readOwner(target);
    if (current) {
      const holderDead = current.host === owner.host && current.pid !== process.pid && !isAlive(current.pid);
      if (holderDead) return { ino: stat.ino, kind: 'dead' };
      // Age is measured against the record's own timestamp, not the file's
      // mtime: a read or a copy can move mtime without the holder being any
      // older than it says it is.
      const tooOld = !Number.isFinite(current.created) || now() - current.created >= staleAfterMs;
      return tooOld ? { ino: stat.ino, kind: 'stale' } : null;
    }

    // Unreadable: a torn write from another tool, or an empty file. Both are
    // judged by age, because there is no record to ask.
    const age = now() - stat.mtimeMs;
    if (stat.size === 0) return age > EMPTY_LOCK_RECOVER_MS ? { ino: stat.ino, kind: 'empty' } : null;
    return age >= staleAfterMs ? { ino: stat.ino, kind: 'stale' } : null;
  };

  /**
   * Remove an abandoned lock by renaming it aside first, then proving the file
   * we moved is the one we judged. Unlinking by path would be simpler and
   * wrong: between the check and the unlink a peer can release, another can
   * acquire, and the unlink removes the new holder's file.
   */
  const takeOver = (verdict: Verdict): boolean => {
    const morgue = `${path}.stale-${process.pid}-${randomBytes(4).toString('hex')}`;
    try {
      renameSync(path, morgue);
    } catch {
      // Gone already: a peer broke or released it. The next create decides.
      return false;
    }

    const moved = judge(morgue);
    if (moved === null || moved.ino !== verdict.ino) {
      // We moved a file that is not the abandoned one: a live peer's fresh
      // lock. Put it back without clobbering anything that may have arrived.
      try {
        linkSync(morgue, path);
      } catch {
        // Someone holds the path again, so their lock wins and this copy is a
        // duplicate its owner will fail to find. Best effort, and the window is
        // the gap between two syscalls.
      }
      try {
        unlinkSync(morgue);
      } catch {
        // Already gone.
      }
      return false;
    }

    try {
      unlinkSync(morgue);
    } catch {
      // Gone; either way the path is free.
    }
    return true;
  };

  for (;;) {
    if (createLockFile(path, body)) return buildHandle();

    const verdict = judge(path);
    if (verdict && takeOver(verdict) && createLockFile(path, body)) return buildHandle();

    if (now() >= deadline) throw new LockBusyError(path, readOwner(path));
    await sleep(retryMs);
  }
}
