import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { Lock, acquireFileLock, LockBusyError } from './index';

const dirs: string[] = [];

function lockPath(): string {
  const dir = mkdtempSync(join(tmpdir(), 'creadev-lock-'));
  dirs.push(dir);
  return join(dir, 'run.lock');
}

function writeOwner(path: string, owner: { pid: number; host: string; created: number; nonce: string }): void {
  writeFileSync(path, JSON.stringify(owner));
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('acquireFileLock', () => {
  it('writes an owner record and removes it on release', async () => {
    const path = lockPath();
    const handle = await acquireFileLock({ path });

    const owner = JSON.parse(readFileSync(path, 'utf8'));
    expect(owner).toMatchObject({ pid: process.pid, host: hostname() });
    expect(owner.nonce).toMatch(/^[A-Za-z0-9_-]{16}$/);

    expect(handle.release()).toBe(true);
    expect(existsSync(path)).toBe(false);
    expect(handle.release()).toBe(false);
  });

  it('refuses a second holder and names who has it', async () => {
    const path = lockPath();
    await acquireFileLock({ path });

    const error = await acquireFileLock({ path, timeoutMs: 0 }).catch((caught) => caught);
    expect(error).toBeInstanceOf(LockBusyError);
    expect(error.code).toBe('LOCK_BUSY');
    expect(error.owner).toMatchObject({ pid: process.pid });
    expect(error.message).toMatch(/held by pid/);
  });

  it('waits for a holder that releases in time', async () => {
    const path = lockPath();
    const first = await acquireFileLock({ path });

    const waiting = acquireFileLock({ path, retryMs: 5, timeoutMs: 1_000 });
    setTimeout(() => first.release(), 20);

    const second = await waiting;
    expect(second.owner.pid).toBe(process.pid);
    second.release();
  });

  it('gives up when the deadline passes', async () => {
    const path = lockPath();
    const first = await acquireFileLock({ path });

    const started = Date.now();
    await expect(acquireFileLock({ path, retryMs: 5, timeoutMs: 40 })).rejects.toBeInstanceOf(LockBusyError);
    expect(Date.now() - started).toBeGreaterThanOrEqual(35);

    first.release();
  });
});

describe('breaking an abandoned lock', () => {
  it('breaks one older than staleMs', async () => {
    const path = lockPath();
    const now = 10_000_000;
    writeOwner(path, { pid: 999_999, host: hostname(), created: now - 60_000, nonce: 'old' });

    const handle = await acquireFileLock({ path, staleMs: 1_000, timeoutMs: 0, now: () => now });
    expect(handle.owner.pid).toBe(process.pid);
    expect(handle.owner.nonce).not.toBe('old');
    handle.release();
  });

  it('breaks one whose holder is dead on this host', async () => {
    const path = lockPath();
    writeOwner(path, { pid: 4242, host: hostname(), created: Date.now(), nonce: 'dead' });

    const handle = await acquireFileLock({
      path,
      timeoutMs: 0,
      isProcessAlive: () => false,
    });
    expect(handle.owner.nonce).not.toBe('dead');
    handle.release();
  });

  it('does not break one whose holder is alive', async () => {
    const path = lockPath();
    writeOwner(path, { pid: 4242, host: hostname(), created: Date.now(), nonce: 'alive' });

    await expect(
      acquireFileLock({ path, timeoutMs: 0, isProcessAlive: () => true }),
    ).rejects.toBeInstanceOf(LockBusyError);
  });

  it('does not enter a body that outlives staleMs (the grace window)', async () => {
    const path = lockPath();
    const now = 10_000_000;
    // staleMs has passed, but the holder may still be inside its body: the
    // measured lost update was exactly this, at 400 ms into a 1200 ms write.
    writeOwner(path, { pid: 999_999, host: hostname(), created: now - 400, nonce: 'slow' });

    await expect(
      acquireFileLock({ path, staleMs: 300, graceMs: 2_000, timeoutMs: 0, now: () => now, isProcessAlive: () => true }),
    ).rejects.toBeInstanceOf(LockBusyError);
  });

  it('takes over once staleMs plus graceMs has passed', async () => {
    const path = lockPath();
    const now = 10_000_000;
    writeOwner(path, { pid: 999_999, host: hostname(), created: now - 2_301, nonce: 'gone' });

    const handle = await acquireFileLock({
      path,
      staleMs: 300,
      graceMs: 2_000,
      timeoutMs: 0,
      now: () => now,
      isProcessAlive: () => true,
    });
    expect(handle.owner.nonce).not.toBe('gone');
    handle.release();
  });

  it('restores the instant takeover when graceMs is 0', async () => {
    const path = lockPath();
    const now = 10_000_000;
    writeOwner(path, { pid: 999_999, host: hostname(), created: now - 400, nonce: 'old' });

    const handle = await acquireFileLock({
      path,
      staleMs: 300,
      graceMs: 0,
      timeoutMs: 0,
      now: () => now,
      isProcessAlive: () => true,
    });
    expect(handle.owner.nonce).not.toBe('old');
    handle.release();
  });

  it('recovers an empty lock file after a second, not the full window', async () => {
    const path = lockPath();
    writeFileSync(path, '');

    // Written a moment ago, this could be a holder mid-write, so it is a live
    // lock even though it carries no owner.
    await expect(acquireFileLock({ path, staleMs: 60_000, timeoutMs: 0 })).rejects.toBeInstanceOf(LockBusyError);

    const old = new Date(Date.now() - 5_000);
    utimesSync(path, old, old);
    const handle = await acquireFileLock({ path, staleMs: 60_000, timeoutMs: 0 });
    expect(handle.owner.nonce).toMatch(/^[A-Za-z0-9_-]{16}$/);
    handle.release();
  });

  it('publishes the record atomically and leaves no temp file', async () => {
    const path = lockPath();
    const handle = await acquireFileLock({ path });

    expect(readdirSync(dirname(path))).toEqual([basename(path)]);
    expect(JSON.parse(readFileSync(path, 'utf8')).nonce).toBe(handle.owner.nonce);
    handle.release();
  });

  it('does not trust a pid from another host', async () => {
    const path = lockPath();
    writeOwner(path, { pid: 4242, host: 'some-other-box', created: Date.now(), nonce: 'remote' });

    // A pid on another machine says nothing about that machine's process table.
    await expect(acquireFileLock({ path, timeoutMs: 0, isProcessAlive: () => false })).rejects.toBeInstanceOf(
      LockBusyError,
    );
  });

  it('treats an unreadable file by its age', async () => {
    const path = lockPath();
    writeFileSync(path, 'not json');

    await expect(acquireFileLock({ path, staleMs: 60_000, timeoutMs: 0 })).rejects.toBeInstanceOf(LockBusyError);

    const past = new Date(Date.now() - 120_000);
    utimesSync(path, past, past);
    const handle = await acquireFileLock({ path, staleMs: 60_000, timeoutMs: 0 });
    expect(handle.owner.pid).toBe(process.pid);
    handle.release();
  });
});

describe('release hygiene', () => {
  it('will not remove a lock that now belongs to someone else', async () => {
    const path = lockPath();
    const handle = await acquireFileLock({ path });

    writeOwner(path, { pid: 1, host: hostname(), created: Date.now(), nonce: 'someone-else' });

    expect(handle.release()).toBe(false);
    expect(existsSync(path)).toBe(true);
    expect(JSON.parse(readFileSync(path, 'utf8')).nonce).toBe('someone-else');
  });

  it('installs one exit hook for every lock it holds', async () => {
    const before = process.listenerCount('exit');
    const handles = await Promise.all(
      Array.from({ length: 3 }, () => acquireFileLock({ path: lockPath() })),
    );
    const after = process.listenerCount('exit');

    expect(after - before).toBeLessThanOrEqual(1);
    for (const handle of handles) handle.release();
  });

  it('refuses a configuration it cannot honour', async () => {
    await expect(acquireFileLock({ path: '' })).rejects.toThrow(/path is required/);
    await expect(acquireFileLock({ path: lockPath(), staleMs: -1 })).rejects.toThrow(/staleMs/);
    await expect(acquireFileLock({ path: lockPath(), graceMs: -1 })).rejects.toThrow(/graceMs/);
    await expect(acquireFileLock({ path: lockPath(), timeoutMs: -1 })).rejects.toThrow(/timeoutMs/);
    await expect(acquireFileLock({ path: lockPath(), retryMs: 0 })).rejects.toThrow(/retryMs/);
  });
});

describe('the in-memory Lock', () => {
  it('issues tokens that are not predictable', () => {
    const lock = new Lock();
    const first = lock.acquire('agent-1').token!;
    lock.forceRelease('agent-1');
    const second = lock.acquire('agent-1').token!;

    expect(first).not.toBe(second);
    expect(first).toMatch(/^agent-1-[A-Za-z0-9_-]{22}$/);
  });
});
