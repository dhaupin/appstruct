import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  withRetry, CircuitBreaker, calculateDelay, withTimeout, Throttler, Bulkhead,
  qosFetch, fetchWithTimeout, isSecureRequest, timeoutSignal, BulkheadFullError,
} from '../src/index';

describe('calculateDelay', () => {
  it('calculates exponential backoff', () => {
    expect(calculateDelay(0, 1000, 30000, 2, false)).toBe(1000);
    expect(calculateDelay(1, 1000, 30000, 2, false)).toBe(2000);
  });

  it('caps at max', () => {
    expect(calculateDelay(10, 1000, 5000, 2, false)).toBe(5000);
  });
});

describe('withRetry', () => {
  it('succeeds on first try', async () => {
    const result = await withRetry(() => Promise.resolve('success'));
    expect(result).toBe('success');
  });

  it('retries on network errors', async () => {
    let attempts = 0;
    const result = await withRetry(() => {
      attempts++;
      if (attempts < 3) throw new Error('network');
      return Promise.resolve('ok');
    }, { retries: 3, baseDelayMs: 10 });
    expect(result).toBe('ok');
  });

  it('lets delayFor replace the computed backoff', async () => {
    const seen: Array<{ attempt: number; computed: number }> = [];
    let attempts = 0;

    const result = await withRetry(
      () => {
        attempts++;
        if (attempts < 3) throw new Error('network');
        return Promise.resolve('ok');
      },
      {
        retries: 2,
        baseDelayMs: 1_000,
        jitter: false,
        delayFor: (error, attempt, computed) => {
          seen.push({ attempt, computed });
          expect((error as Error).message).toBe('network');
          return 0;
        },
      },
    );

    expect(result).toBe('ok');
    expect(seen).toEqual([
      { attempt: 0, computed: 1_000 },
      { attempt: 1, computed: 2_000 },
    ]);
  });

  it('refuses a delayFor that returns a non-finite delay', async () => {
    await expect(
      withRetry(() => Promise.reject(new Error('network')), {
        retries: 1,
        baseDelayMs: 1,
        delayFor: () => Number.NaN,
      }),
    ).rejects.toThrow(RangeError);
  });

  it('does not call delayFor when there is no retry left', async () => {
    const delayFor = vi.fn(() => 0);
    await expect(
      withRetry(() => Promise.reject(new Error('network')), { retries: 0, delayFor }),
    ).rejects.toThrow('network');
    expect(delayFor).not.toHaveBeenCalled();
  });
});

describe('CircuitBreaker', () => {
  let breaker: CircuitBreaker;

  beforeEach(() => {
    breaker = new CircuitBreaker({ failureThreshold: 2, resetTimeoutMs: 500 });
  });

  it('starts closed', () => {
    expect(breaker.status).toBe('closed');
  });

  it('opens after failures', async () => {
    await expect(breaker.execute(() => Promise.reject(new Error('fail')))).rejects.toThrow();
    await expect(breaker.execute(() => Promise.reject(new Error('fail')))).rejects.toThrow();
    expect(breaker.status).toBe('open');
  });
});

describe('withTimeout', () => {
  it('resolves within timeout', async () => {
    const result = await withTimeout(async () => 'ok', { ms: 100 });
    expect(result).toBe('ok');
  });

  it('rejects on timeout', async () => {
    await expect(
      withTimeout(async () => new Promise(r => setTimeout(() => r('ok'), 200)), { ms: 50 })
    ).rejects.toThrow();
  });
});

describe('Throttler', () => {
  it('should throttle function calls', () => {
    const t = new Throttler({ limit: 2, window: 100 });
    let count = 0;
    const fn = t.throttle(() => count++);
    fn(); fn(); fn();
    expect(count).toBe(2);
  });

  it('should clear', () => {
    const t = new Throttler();
    t.clear();
    expect(t.stats().tracked).toBe(0);
  });
});

describe('Bulkhead', () => {
  it('should check isFull', async () => {
    const b = new Bulkhead({ concurrency: 1 });
    b.run(async () => {
      await new Promise(r => setTimeout(r, 50));
      return 'done';
    });
    expect(b.isFull()).toBe(true);
  });

  it('should get status', () => {
    const b = new Bulkhead({ concurrency: 5 });
    const status = b.getStatus();
    expect(status.running).toBe(0);
    expect(status.queued).toBe(0);
  });
});

describe('qosFetch', () => {
  it('retries retryable HTTP statuses', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('', { status: 500 }))
      .mockResolvedValueOnce(new Response('ok', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const res = await qosFetch('https://example.com', { retries: 1, baseDelayMs: 1, timeout: 50 });
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
  });

  it('returns the last response when retries are exhausted', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('', { status: 503 }));
    vi.stubGlobal('fetch', fetchMock);
    const res = await qosFetch('https://example.com', { retries: 1, baseDelayMs: 1, timeout: 50 });
    expect(res.status).toBe(503);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
  });

  it('waits what Retry-After asked for, even past maxDelayMs', async () => {
    vi.useFakeTimers();
    try {
      const fetchMock = vi.fn()
        .mockResolvedValueOnce(new Response('', { status: 429, headers: { 'Retry-After': '7' } }))
        .mockResolvedValueOnce(new Response('ok', { status: 200 }));
      vi.stubGlobal('fetch', fetchMock);

      const pending = qosFetch('https://example.com', {
        retries: 1, baseDelayMs: 1, maxDelayMs: 10, timeout: 60_000,
      });

      await vi.advanceTimersByTimeAsync(6_999);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(1);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      await expect(pending).resolves.toMatchObject({ status: 200 });
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it('caps a Retry-After a hostile upstream set to thirty years', async () => {
    vi.useFakeTimers();
    try {
      const fetchMock = vi.fn()
        .mockResolvedValueOnce(new Response('', { status: 429, headers: { 'Retry-After': '999999999' } }))
        .mockResolvedValueOnce(new Response('ok', { status: 200 }));
      vi.stubGlobal('fetch', fetchMock);

      const pending = qosFetch('https://example.com', {
        retries: 1, baseDelayMs: 1, timeout: 60_000, maxRetryAfterMs: 5_000,
      });

      await vi.advanceTimersByTimeAsync(4_999);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(1);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      await expect(pending).resolves.toMatchObject({ status: 200 });
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it('cancels a retried body but leaves the final response body readable', async () => {
    let firstCancelled = 0;
    let finalCancelled = 0;
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(new ReadableStream({ cancel: () => { firstCancelled++ } }), { status: 503 }))
      .mockResolvedValueOnce(new Response(new ReadableStream({ cancel: () => { finalCancelled++ } }), { status: 503 }));
    vi.stubGlobal('fetch', fetchMock);

    const res = await qosFetch('https://example.com', { retries: 1, baseDelayMs: 0, timeout: 50 });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(res.status).toBe(503);
    expect(firstCancelled).toBe(1);
    expect(finalCancelled).toBe(0);
    vi.unstubAllGlobals();
  });

  it('does not retry POST by default', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('', { status: 500 }));
    vi.stubGlobal('fetch', fetchMock);
    const res = await qosFetch('https://example.com', { method: 'POST', retries: 2, baseDelayMs: 1, timeout: 50 });
    expect(res.status).toBe(500);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it('refuses retryUnsafeMethods on a POST without an idempotency key', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      qosFetch('https://example.com', { method: 'POST', retryUnsafeMethods: true, retries: 1, timeout: 50 }),
    ).rejects.toThrow(/needs an idempotencyKey/);
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('retries POST when retryUnsafeMethods is true and a key is supplied', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('', { status: 500 }))
      .mockResolvedValueOnce(new Response('ok', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const res = await qosFetch('https://example.com', {
      method: 'POST', retryUnsafeMethods: true, idempotencyKey: 'checkout:sub_123',
      retries: 1, baseDelayMs: 1, timeout: 50,
    });
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
  });

  it('sends the same idempotency header on every attempt', async () => {
    const seen: Array<string | null> = [];
    const fetchMock = vi.fn().mockImplementation((_url, init: RequestInit) => {
      seen.push(new Headers(init.headers).get('Idempotency-Key'));
      return Promise.resolve(seen.length < 3 ? new Response('', { status: 503 }) : new Response('ok', { status: 200 }));
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await qosFetch('https://example.com', {
      method: 'PATCH', retryUnsafeMethods: true, idempotencyKey: 'refund:pay_1',
      retries: 2, baseDelayMs: 1, timeout: 50,
    });

    expect(res.status).toBe(200);
    expect(seen).toEqual(['refund:pay_1', 'refund:pay_1', 'refund:pay_1']);
    vi.unstubAllGlobals();
  });

  it('honours a custom idempotency header and keeps the caller\'s other headers', async () => {
    const fetchMock = vi.fn().mockImplementation((_url, init: RequestInit) => {
      const headers = new Headers(init.headers);
      expect(headers.get('X-Request-Id')).toBe('r-1');
      expect(headers.get('X-Idempotency')).toBe('k-1');
      return Promise.resolve(new Response('ok', { status: 200 }));
    });
    vi.stubGlobal('fetch', fetchMock);

    await qosFetch('https://example.com', {
      method: 'POST', retryUnsafeMethods: true, idempotencyKey: 'k-1', idempotencyHeader: 'X-Idempotency',
      headers: { 'X-Request-Id': 'r-1' }, retries: 0, timeout: 50,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it('refuses a key that conflicts with a header the caller already set', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      qosFetch('https://example.com', {
        method: 'POST', retryUnsafeMethods: true, idempotencyKey: 'k-1',
        headers: { 'Idempotency-Key': 'other' }, retries: 1, timeout: 50,
      }),
    ).rejects.toThrow(/already set to a different value/);
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('refuses a key that is not header-safe', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      qosFetch('https://example.com', {
        method: 'POST', retryUnsafeMethods: true, idempotencyKey: 'bad\r\nX-Injected: 1', retries: 1, timeout: 50,
      }),
    ).rejects.toThrow(/printable ASCII/);
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('still applies the timeout to a keyed retry', async () => {
    const fetchMock = vi.fn().mockImplementation((_url, init: RequestInit) => new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      qosFetch('https://example.com', {
        method: 'POST', retryUnsafeMethods: true, idempotencyKey: 'k-1', retries: 1, baseDelayMs: 1, timeout: 10,
      }),
    ).rejects.toThrow();
    vi.unstubAllGlobals();
  });

  it('accepts the timeout alias', async () => {
    const fetchMock = vi.fn().mockImplementation((_url, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(qosFetch('https://example.com', { timeout: 10, retries: 0 })).rejects.toThrow();
    vi.unstubAllGlobals();
  });
});

describe('fetchWithTimeout', () => {
  it('aborts when the caller signal aborts', async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn().mockImplementation((_url, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    }));
    vi.stubGlobal('fetch', fetchMock);
    const p = fetchWithTimeout('https://example.com', { signal: controller.signal, timeoutMs: 1000 });
    controller.abort();
    await expect(p).rejects.toThrow();
    vi.unstubAllGlobals();
  });
});

describe('CircuitBreaker half-open', () => {
  it('closes after successThreshold probes', async () => {
    const b = new CircuitBreaker({ failureThreshold: 1, successThreshold: 2, resetTimeoutMs: 1 });
    await expect(b.execute(() => Promise.reject(new Error('fail')))).rejects.toThrow();
    expect(b.status).toBe('open');
    await new Promise(r => setTimeout(r, 5));
    expect(b.canExecute).toBe(true);
    await b.execute(() => Promise.resolve('ok'));
    await b.execute(() => Promise.resolve('ok'));
    expect(b.status).toBe('closed');
  });
});

describe('Bulkhead queue', () => {
  it('drains queued calls', async () => {
    const b = new Bulkhead({ concurrency: 1 });
    const order: string[] = [];
    const p1 = b.run(async () => {
      await new Promise(r => setTimeout(r, 20));
      order.push('a');
      return 'a';
    });
    const p2 = b.run(async () => {
      order.push('b');
      return 'b';
    });
    await Promise.all([p1, p2]);
    expect(order).toEqual(['a', 'b']);
    expect(b.getStatus().running).toBe(0);
    expect(b.getStatus().queued).toBe(0);
  });

  it('rejects non-positive concurrency', () => {
    expect(() => new Bulkhead({ concurrency: 0 })).toThrow();
  });
});

describe('Throttler keys', () => {
  it('keeps same-named functions in separate buckets', () => {
    const t = new Throttler({ limit: 1, window: 1000 });
    let a = 0;
    let b = 0;
    const f1 = t.throttle(function same() { a++; });
    const f2 = t.throttle(function same() { b++; });
    f1();
    f1();
    f2();
    f2();
    expect(a).toBe(1);
    expect(b).toBe(1);
  });
});

describe('isSecureRequest', () => {
  it('detects secure proxy headers case-insensitively', () => {
    expect(isSecureRequest({ 'CF-Visitor': '{"scheme":"https"}' })).toBe(true);
    expect(isSecureRequest({ 'x-forwarded-proto': 'https' })).toBe(true);
    expect(isSecureRequest({ 'X-Forwarded-Proto': 'http' })).toBe(false);
    expect(isSecureRequest({})).toBe(false);
  });
});

describe('edge hardening', () => {
  it('rejects negative retries', async () => {
    await expect(withRetry(async () => 1, { retries: -1 })).rejects.toBeInstanceOf(RangeError);
  });

  it('rejects fractional retries', async () => {
    await expect(withRetry(async () => 1, { retries: 1.5 })).rejects.toBeInstanceOf(RangeError);
  });

  it('rejects a negative timeoutSignal', () => {
    expect(() => timeoutSignal(-1)).toThrow(RangeError);
  });

  it('rejects an infinite withTimeout', async () => {
    await expect(withTimeout(async () => 1, { ms: Infinity })).rejects.toBeInstanceOf(RangeError);
  });

  it('rejects an infinite fetch timeout', async () => {
    await expect(fetchWithTimeout('https://example.com', { timeoutMs: Infinity }))
      .rejects.toBeInstanceOf(RangeError);
  });

  it('rejects a full bulkhead queue', async () => {
    const b = new Bulkhead({ concurrency: 1, maxQueue: 0 });
    let release!: () => void;
    const first = b.run(() => new Promise<number>((resolve) => { release = () => resolve(1); }));
    await expect(b.run(async () => 2)).rejects.toBeInstanceOf(BulkheadFullError);
    release();
    await first;
  });

  it('caps concurrent half-open probes', async () => {
    const cb = new CircuitBreaker({
      failureThreshold: 1,
      successThreshold: 1,
      resetTimeoutMs: 1,
      halfOpenMaxCalls: 1,
    });
    await expect(cb.execute(async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    await new Promise((r) => setTimeout(r, 5));
    let release!: () => void;
    const probe = cb.execute(() => new Promise<number>((resolve) => { release = () => resolve(1); }));
    await expect(cb.execute(async () => 2)).rejects.toThrow('Circuit open');
    release();
    await probe;
  });

  it('reads Forwarded, X-Forwarded-Ssl, and Front-End-Https', () => {
    expect(isSecureRequest({ Forwarded: 'for=1.2.3.4;proto=https;by=5.6.7.8' })).toBe(true);
    expect(isSecureRequest({ 'X-Forwarded-Ssl': 'on' })).toBe(true);
    expect(isSecureRequest({ 'Front-End-Https': 'on' })).toBe(true);
  });

  it('rejects negative qosFetch retries', async () => {
    await expect(qosFetch('https://example.com', { retries: -1 })).rejects.toBeInstanceOf(RangeError);
  });
});

