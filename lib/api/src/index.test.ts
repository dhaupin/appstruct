import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ApiClient, createApi, get, post, put, del } from '../src/index';

describe('ApiClient', () => {
  let client: ApiClient;

  beforeEach(() => {
    client = createApi({ baseUrl: 'https://api.test.com', retries: 0 });
  });

  it('creates client with defaults', () => {
    expect(client).toBeDefined();
  });

  it('extends Request type', () => {
    expect(client.get).toBeDefined();
    expect(client.post).toBeDefined();
  });

  it('leaves no abort timer armed when the request throws', async () => {
    vi.useFakeTimers();
    const original = globalThis.fetch;
    globalThis.fetch = vi.fn().mockRejectedValue(new Error('boom')) as unknown as typeof fetch;
    try {
      const failing = createApi({ baseUrl: 'https://api.test.com', retries: 0, timeout: 5000 });
      await expect(failing.get('/x')).resolves.toMatchObject({ ok: false, status: 0, error: 'boom' });
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      globalThis.fetch = original;
      vi.useRealTimers();
    }
  });
});

describe('get', () => {
  it('is a function', () => {
    expect(typeof get).toBe('function');
  });
});

describe('post', () => {
  it('is a function', () => {
    expect(typeof post).toBe('function');
  });
});

describe('put', () => {
  it('is a function', () => {
    expect(typeof put).toBe('function');
  });
});

describe('del', () => {
  it('is a function', () => {
    expect(typeof del).toBe('function');
  });
});
