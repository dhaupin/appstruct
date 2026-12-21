import { describe, it, expect } from 'vitest';
import { Cache, createCache, estimateBytes } from './index';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('Cache', () => {
  it('creates cache', () => {
    const cache = createCache();
    expect(cache).toBeDefined();
  });

  it('stores a value and reads it back', () => {
    const cache = createCache<string>();
    expect(cache.set('k', 'v')).toBe(true);
    expect(cache.get('k')).toBe('v');
    expect(cache.has('k')).toBe(true);
  });

  it('counts a miss and returns undefined', () => {
    const cache = createCache<string>();
    expect(cache.get('absent')).toBeUndefined();
    expect(cache.stats()).toMatchObject({ hits: 0, misses: 1, hitRate: 0 });
  });
});

describe('the byte budget', () => {
  it('evicts on bytes, not only on entries', () => {
    const cache = createCache<string>({ maxSize: 100, maxBytes: 10 });
    cache.set('a', 'aaaa');
    cache.set('b', 'bbbb');
    expect(cache.stats().bytes).toBe(8);

    cache.set('c', 'cccc');
    expect(cache.stats()).toMatchObject({ size: 2, bytes: 8, evictions: 1 });
    expect(cache.has('a')).toBe(false);
    expect(cache.has('b')).toBe(true);
    expect(cache.has('c')).toBe(true);
  });

  it('refuses a value that could never fit, and keeps what is cached', () => {
    const cache = createCache<string>({ maxBytes: 10 });
    cache.set('small', 'aaaa');

    expect(cache.set('huge', 'x'.repeat(11))).toBe(false);
    expect(cache.has('small')).toBe(true);
    expect(cache.stats()).toMatchObject({ size: 1, bytes: 4, rejected: 1, evictions: 0 });
  });

  it('counts a replacement once', () => {
    const cache = createCache<string>({ maxBytes: 100 });
    cache.set('k', 'aaaa');
    cache.set('k', 'aaaaaaaa');
    expect(cache.stats()).toMatchObject({ size: 1, bytes: 8 });
    expect(cache.get('k')).toBe('aaaaaaaa');
  });

  it('subtracts bytes on delete and clear', () => {
    const cache = createCache<string>({ maxBytes: 100 });
    cache.set('a', 'aaaa');
    cache.set('b', 'bbbb');
    cache.delete('a');
    expect(cache.stats().bytes).toBe(4);

    cache.clear();
    expect(cache.stats()).toMatchObject({ size: 0, bytes: 0, evictions: 0, rejected: 0 });
  });

  it('takes a measure of its own', () => {
    const cache = createCache<{ id: number }>({ maxBytes: 25, measure: () => 10 });
    expect(cache.set('a', { id: 1 })).toBe(true);
    expect(cache.set('b', { id: 2 })).toBe(true);

    // 10 fits once room is made, so the entry is admitted and the oldest goes.
    expect(cache.set('c', { id: 3 })).toBe(true);
    expect(cache.stats()).toMatchObject({ size: 2, bytes: 20, evictions: 1, rejected: 0 });
    expect(cache.has('a')).toBe(false);
  });

  it('measures strings in UTF-8 bytes', () => {
    expect(estimateBytes('abc')).toBe(3);
    expect(estimateBytes('é')).toBe(2);
    expect(estimateBytes('日本語')).toBe(9);

    const cache = createCache<string>({ maxBytes: 3 });
    expect(cache.set('a', 'é')).toBe(true);
    expect(cache.set('b', 'éé')).toBe(false);
  });

  it('refuses a value it cannot measure rather than guessing', () => {
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;

    const cache = createCache({ maxBytes: 100 });
    expect(cache.set('cycle', cyclic)).toBe(false);
    expect(cache.stats()).toMatchObject({ size: 0, bytes: 0, rejected: 1 });
  });

  it('refuses a measure that is not a size', () => {
    const cache = createCache<string>({ maxBytes: 100, measure: () => Number.NaN });
    expect(cache.set('a', 'x')).toBe(false);
    expect(cache.stats().rejected).toBe(1);
  });
});

describe('eviction order', () => {
  it('evicts by recency of access, not of insertion', () => {
    const cache = createCache<string>({ maxSize: 2 });
    cache.set('a', '1');
    cache.set('b', '2');
    cache.get('a');
    cache.set('c', '3');

    expect(cache.has('b')).toBe(false);
    expect(cache.has('a')).toBe(true);
    expect(cache.keys()).toEqual(['a', 'c']);
  });

  it('does not let has() count as a hit or reorder', () => {
    const cache = createCache<string>({ maxSize: 2 });
    cache.set('a', '1');
    cache.set('b', '2');
    cache.has('a');
    cache.set('c', '3');

    expect(cache.has('a')).toBe(false);
    expect(cache.stats()).toMatchObject({ hits: 0, misses: 0 });
  });
});

describe('expiry', () => {
  it('drops an expired value on read', async () => {
    const cache = createCache<string>();
    cache.set('k', 'v', { ttl: 1 });
    await sleep(5);

    expect(cache.get('k')).toBeUndefined();
    expect(cache.stats()).toMatchObject({ size: 0, misses: 1, bytes: 0 });
  });

  it('skips expired values in a snapshot without counting hits', async () => {
    const cache = createCache<string>();
    cache.set('old', 'v', { ttl: 1 });
    cache.set('new', 'v', { ttl: 10_000 });
    await sleep(5);

    expect(cache.values()).toEqual(['v']);
    expect(cache.stats().hits).toBe(0);

    expect(cache.clean()).toBe(1);
  });
});

describe('configuration', () => {
  it('refuses a configuration it cannot honour', () => {
    expect(() => createCache({ maxSize: 0 })).toThrow(/positive integer/);
    expect(() => createCache({ maxBytes: 0 })).toThrow(/positive number/);
    expect(() => createCache({ maxBytes: Number.NaN })).toThrow(/positive number/);
    expect(() => createCache({ ttl: -1 })).toThrow(/non-negative/);
  });

  it('defaults to a 64 MiB budget', () => {
    expect(new Cache().stats().maxBytes).toBe(64 * 1024 * 1024);
  });
});
