import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ApiClient, createApi, get, parseRetryAfter } from '../src/index';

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

describe('retries', () => {
  const respond = (...statuses: Array<number | Error | { status: number; retryAfter?: string }>) => {
    const calls: string[] = [];
    const fn = vi.fn(async (url: string | URL | Request) => {
      calls.push(String(url));
      const next = statuses.shift();
      if (next instanceof Error) throw next;
      const status = typeof next === 'object' ? next.status : (next ?? 200);
      const headers: Record<string, string> = { 'content-type': 'application/json' };
      if (typeof next === 'object' && next.retryAfter) headers['retry-after'] = next.retryAfter;
      return new Response(JSON.stringify({ attempt: statuses.length }), { status, headers });
    });
    globalThis.fetch = fn as unknown as typeof fetch;
    return { fn, calls };
  };

  let original: typeof fetch;
  beforeEach(() => {
    original = globalThis.fetch;
  });
  afterEach(() => {
    globalThis.fetch = original;
  });

  it('retries a server error, which fetch does not throw on', async () => {
    const { fn } = respond(503, 200);
    const client = createApi({ baseUrl: 'https://api.test', retries: 2, retryDelay: 0 });

    const res = await client.get('/x');

    expect(fn).toHaveBeenCalledTimes(2);
    expect(res).toMatchObject({ ok: true, status: 200 });
  });

  it('retries a 429', async () => {
    const { fn } = respond(429, 200);
    const client = createApi({ baseUrl: 'https://api.test', retries: 1, retryDelay: 0 });

    await expect(client.get('/x')).resolves.toMatchObject({ ok: true, status: 200 });
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('does not retry an answer: a 404 is final', async () => {
    const { fn } = respond(404);
    const client = createApi({ baseUrl: 'https://api.test', retries: 3, retryDelay: 0 });

    const res = await client.get('/missing');

    expect(fn).toHaveBeenCalledTimes(1);
    expect(res).toMatchObject({ ok: false, status: 404 });
  });

  it('reports the last status when the retries run out, not a 0', async () => {
    const { fn } = respond(503, 503, 503);
    const client = createApi({ baseUrl: 'https://api.test', retries: 2, retryDelay: 0 });

    const res = await client.get('/x');

    expect(fn).toHaveBeenCalledTimes(3);
    expect(res).toMatchObject({ ok: false, status: 503, error: 'HTTP 503' });
  });

  it('waits what Retry-After asked for instead of the backoff guess', async () => {
    const { fn } = respond({ status: 429, retryAfter: '0' }, 200);
    // The backoff for this attempt would be 30 s; the server said 0.
    const client = createApi({ baseUrl: 'https://api.test', retries: 1, retryDelay: 30_000 });

    const started = Date.now();
    await expect(client.get('/x')).resolves.toMatchObject({ ok: true, status: 200 });

    expect(fn).toHaveBeenCalledTimes(2);
    expect(Date.now() - started).toBeLessThan(1_000);
  });
});

describe('parseRetryAfter', () => {
  it('reads delay-seconds', () => {
    expect(parseRetryAfter('120')).toBe(120_000);
    expect(parseRetryAfter('0')).toBe(0);
  });

  it('reads an HTTP date against the given now', () => {
    const now = Date.parse('2015-10-21T07:28:00Z');
    expect(parseRetryAfter('Wed, 21 Oct 2015 07:28:00 GMT', now)).toBe(0);
    expect(parseRetryAfter('Wed, 21 Oct 2015 07:29:00 GMT', now)).toBe(60_000);
  });

  it('returns null for nothing it can read', () => {
    expect(parseRetryAfter(null)).toBeNull();
    expect(parseRetryAfter('')).toBeNull();
    expect(parseRetryAfter('soon')).toBeNull();
  });
});

describe('module-level helpers', () => {
  it('get uses an absolute path as given', async () => {
    const original = globalThis.fetch;
    const fn = vi.fn(async () => new Response('{"ok":1}', { status: 200 }));
    globalThis.fetch = fn as unknown as typeof fetch;
    try {
      await expect(get('https://elsewhere.test/x')).resolves.toMatchObject({ status: 200 });
      expect(String(fn.mock.calls[0][0])).toBe('https://elsewhere.test/x');
    } finally {
      globalThis.fetch = original;
    }
  });
});
