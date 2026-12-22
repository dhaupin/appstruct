import { describe, expect, it } from 'vitest';
import { RateLimiter, createRateLimiter, memoryRateLimitStore } from './index';

function clockAt(start = 1_000_000) {
  let at = start;
  return { now: () => at, advance: (ms: number) => (at += ms) };
}

describe('createRateLimiter over a shared store', () => {
  it('enforces one budget across two limiter instances', async () => {
    const store = memoryRateLimitStore();
    const a = createRateLimiter({ maxRequests: 3, windowMs: 60_000, store });
    const b = createRateLimiter({ maxRequests: 3, windowMs: 60_000, store });

    expect((await a.check('user-1')).allowed).toBe(true);
    expect((await b.check('user-1')).allowed).toBe(true);
    expect((await a.check('user-1')).allowed).toBe(true);
    expect((await b.check('user-1')).allowed).toBe(false);
    expect((await a.check('user-1')).allowed).toBe(false);
  });

  it('does not let concurrent requests both see an empty window', async () => {
    const store = memoryRateLimitStore();
    const limiter = createRateLimiter({ maxRequests: 1, windowMs: 60_000, store });

    const results = await Promise.all([limiter.check('user-1'), limiter.check('user-1')]);

    expect(results.filter((r) => r.allowed)).toHaveLength(1);
  });

  it('keeps endpoints on separate budgets and names the reset', async () => {
    const clock = clockAt();
    const limiter = createRateLimiter({
      maxRequests: 1,
      windowMs: 10_000,
      store: memoryRateLimitStore(),
      now: clock.now,
    });

    const first = await limiter.check('user-1', 'login');
    const other = await limiter.check('user-1', 'upload');
    const blocked = await limiter.check('user-1', 'login');

    expect(first.allowed).toBe(true);
    expect(other.allowed).toBe(true);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfter).toBe(10);
    expect(blocked.resetAt).toBe(Math.floor(clock.now() / 10_000) * 10_000 + 10_000);
  });

  it('starts a fresh window after the boundary', async () => {
    const clock = clockAt(0);
    const limiter = createRateLimiter({
      maxRequests: 1,
      windowMs: 1_000,
      store: memoryRateLimitStore(),
      now: clock.now,
    });

    expect((await limiter.check('k')).allowed).toBe(true);
    expect((await limiter.check('k')).allowed).toBe(false);

    clock.advance(1_000);

    expect((await limiter.check('k')).allowed).toBe(true);
  });

  it('reads remaining without spending a request, and resets on demand', async () => {
    const limiter = createRateLimiter({ maxRequests: 2, windowMs: 60_000, store: memoryRateLimitStore() });

    expect(await limiter.remaining('k')).toBe(2);
    await limiter.check('k');
    expect(await limiter.remaining('k')).toBe(1);
    await limiter.reset('k');
    expect(await limiter.remaining('k')).toBe(2);
  });

  it('refuses every request when the limit is zero, and still records the window', async () => {
    const limiter = createRateLimiter({ maxRequests: 0, windowMs: 60_000, store: memoryRateLimitStore() });

    const result = await limiter.check('k');

    expect(result.allowed).toBe(false);
    expect(result.remaining).toBe(0);
    expect(result.retryAfter).toBeGreaterThan(0);
  });

  it('validates its options', () => {
    expect(() => createRateLimiter({ maxRequests: 1, windowMs: 0, store: memoryRateLimitStore() })).toThrow(
      RangeError,
    );
    expect(() =>
      createRateLimiter({ maxRequests: 1, windowMs: 1, store: undefined as never }),
    ).toThrow(RangeError);
  });
});

describe('the in-memory limiter still behaves', () => {
  it('allows up to the limit and then refuses with a retryAfter', () => {
    const limiter = new RateLimiter({ maxRequests: 2, windowMs: 60_000 });
    try {
      expect(limiter.check('k').allowed).toBe(true);
      expect(limiter.check('k').allowed).toBe(true);
      const blocked = limiter.check('k');
      expect(blocked.allowed).toBe(false);
      expect(blocked.retryAfter).toBeGreaterThan(0);
      expect(limiter.remaining('k')).toBe(0);
      limiter.reset('k');
      expect(limiter.remaining('k')).toBe(2);
    } finally {
      limiter.destroy();
    }
  });
});
