/**
 * A lock that other processes can see.
 *
 * `Lock` is a Map: it coordinates callers inside one process and nothing else.
 * Two CLIs pointed at the same directory, or a cron job overlapping the run
 * before it, both win that lock and both proceed. The filesystem is the shared
 * thing those processes already have, so this is a lock file opened O_EXCL.
 *
 * WHAT THE FILE PROVES:
 * That the creation was atomic. `open(path, 'wx')` is one syscall; two writers
 * cannot both succeed.
 *
 * WHAT IT DOES NOT PROVE:
 * That the holder is alive. A record naming a dead pid on this host, or one
 * older than `staleMs`, is treated as abandoned and broken. A SIGKILLed holder
 * is exactly that case, which is why `staleMs` is the guarantee and the exit
 * hook is only a convenience.
 */

import { closeSync, openSync, readFileSync, statSync, unlinkSync, writeSync } from 'node:fs';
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

function ageOf(path: string): number | null {
  try {
    return statSync(path).mtimeMs;
  } catch {
    return null;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Take the lock, or wait for it, or throw `LockBusyError` once `timeoutMs` is spent.
 */
export async function acquireFileLock(options: FileLockOptions): Promise<FileLockHandle> {
  const path = options.path;
  const staleMs = options.staleMs ?? 30_000;
  const timeoutMs = options.timeoutMs ?? 5_000;
  const retryMs = options.retryMs ?? 50;
  const isAlive = options.isProcessAlive ?? defaultIsProcessAlive;
  const now = options.now ?? Date.now;
  const releaseOnExit = options.releaseOnExit ?? true;

  if (typeof path !== 'string' || path.length === 0) throw new Error('lock: path is required');
  if (!Number.isFinite(staleMs) || staleMs < 0) throw new Error('lock: staleMs must be >= 0');
  if (!Number.isFinite(timeoutMs) || timeoutMs < 0) throw new Error('lock: timeoutMs must be >= 0');
  if (!Number.isFinite(retryMs) || retryMs <= 0) throw new Error('lock: retryMs must be > 0');

  const deadline = now() + timeoutMs;
  const owner: FileLockOwner = {
    pid: process.pid,
    host: hostname(),
    created: now(),
    nonce: randomBytes(12).toString('base64url'),
  };
  const body = JSON.stringify(owner);

  const tryCreate = (): FileLockHandle | null => {
    let fd: number;
    try {
      fd = openSync(path, 'wx');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') return null;
      throw error;
    }

    try {
      writeSync(fd, body);
    } finally {
      closeSync(fd);
    }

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

  const abandoned = (current: FileLockOwner): boolean => {
    const tooOld = !Number.isFinite(current.created) || now() - current.created >= staleMs;
    const holderDead = current.host === owner.host && current.pid !== process.pid && !isAlive(current.pid);
    return tooOld || holderDead;
  };

  const breakIfUnchanged = (expected: FileLockOwner): void => {
    const again = readOwner(path);
    if (again && again.nonce === expected.nonce) {
      try {
        unlinkSync(path);
      } catch {
        // Someone else broke or released it first; the next create decides.
      }
    }
  };

  for (;;) {
    const created = tryCreate();
    if (created) return created;

    const current = readOwner(path);
    if (current && abandoned(current)) {
      breakIfUnchanged(current);
      const retried = tryCreate();
      if (retried) return retried;
    } else if (current === null) {
      // Unreadable: either another process is mid-write, or the file is
      // garbage. Mid-write resolves in a moment; garbage never will, and it has
      // no `created` for the age check - so its mtime stands in.
      const mtime = ageOf(path);
      if (mtime !== null && now() - mtime >= staleMs) {
        try {
          unlinkSync(path);
        } catch {
          // Raced away; the next create decides.
        }
        const retried = tryCreate();
        if (retried) return retried;
      }
    }

    if (now() >= deadline) throw new LockBusyError(path, readOwner(path));
    await sleep(retryMs);
  }
}
