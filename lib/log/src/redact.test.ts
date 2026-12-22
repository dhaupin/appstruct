import { describe, it, expect } from 'vitest';
import { REDACTED, isSecretKey, redact, redactString, serialiseError } from '../src/redact';

describe('isSecretKey', () => {
  it('matches a secret key however it is spelled', () => {
    for (const key of ['password', 'PASSWORD', 'api_key', 'apiKey', 'X-Api-Key', 'authorization', 'Cookie']) {
      expect(isSecretKey(key), key).toBe(true);
    }
  });

  it('matches a stem inside a longer key', () => {
    for (const key of ['db_password', 'userPassword', 'stripeSecretKey', 'refreshToken', 'aws_secret_access_key']) {
      expect(isSecretKey(key), key).toBe(true);
    }
  });

  it('leaves an ordinary key alone', () => {
    for (const key of ['userId', 'count', 'email', 'amountCents', 'status']) {
      expect(isSecretKey(key), key).toBe(false);
    }
  });

  it('takes extra keys, matched the same way', () => {
    expect(isSecretKey('reddit_username')).toBe(false);
    expect(isSecretKey('reddit_username', { keys: ['reddit_username'] })).toBe(true);
    expect(isSecretKey('REDDIT-USERNAME', { keys: ['reddit_username'] })).toBe(true);
  });

  it('allows a key back only when it is named exactly', () => {
    expect(isSecretKey('tokenCount', { allow: ['tokenCount'] })).toBe(false);
    // The allow list is exact: it does not un-redact the stem everywhere.
    expect(isSecretKey('otherTokenCount', { allow: ['tokenCount'] })).toBe(true);
  });
});

describe('redactString', () => {
  it('redacts an auth scheme and its credential', () => {
    expect(redactString('Authorization: Bearer abc123def456')).toBe(`Authorization: Bearer ${REDACTED}`);
    expect(redactString('auth=Basic dXNlcjpwYXNz')).toBe(`auth=Basic ${REDACTED}`);
  });

  it('redacts a JWT wherever it sits', () => {
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dBjftJeZ4CVPmB92K27uhbUJU1p1r_wW1gFWFOEjXk';
    expect(redactString(`token was ${jwt} in the header`)).toBe(`token was ${REDACTED} in the header`);
  });

  it('redacts provider tokens by prefix', () => {
    expect(redactString('ghp_0123456789abcdefghijABCDEFGHIJ')).toBe(REDACTED);
    expect(redactString('github_pat_11ABCDEFG0abcdefghij_klmnop')).toBe(REDACTED);
    expect(redactString('sk_live_51Habcdefgh')).toBe(REDACTED);
    expect(redactString('whsec_abcdefghij')).toBe(REDACTED);
    expect(redactString('AKIAIOSFODNN7EXAMPLE')).toBe(REDACTED);
    expect(redactString('xoxb-1234567890-abcdefghij')).toBe(REDACTED);
  });

  it('keeps the shape of a URL and loses the credential', () => {
    expect(redactString('postgres://app:hunter2@db.internal:5432/app')).toBe(
      `postgres://${REDACTED}@db.internal:5432/app`,
    );
    expect(redactString('https://user:pa55@example.test/x')).toBe(`https://${REDACTED}@example.test/x`);
  });

  it('redacts a sensitive query parameter', () => {
    expect(redactString('GET /reset?token=abc123&next=/home')).toBe(`GET /reset?token=${REDACTED}&next=/home`);
    expect(redactString('/cb?code=1&api_key=k3y&state=2')).toBe(`/cb?code=1&api_key=${REDACTED}&state=2`);
  });

  it('leaves an innocent string intact', () => {
    const line = 'checkout completed for order 42 in 13 ms';
    expect(redactString(line)).toBe(line);
  });

  it('cuts a long string after redacting it', () => {
    const long = `${'a'.repeat(50)}Bearer abcdefghij`;
    const out = redactString(long, { maxString: 20 });
    expect(out.startsWith('a'.repeat(20))).toBe(true);
    expect(out).toContain('chars cut');
  });
});

describe('redact', () => {
  it('redacts by key, deeply, and leaves the rest alone', () => {
    const out = redact({
      userId: 'u_1',
      password: 'hunter2',
      session: { token: 'abc', createdAt: 1 },
    });

    expect(out).toEqual({
      userId: 'u_1',
      password: REDACTED,
      session: REDACTED,
    });
  });

  it('redacts a secret inside an array of objects', () => {
    const out = redact([{ user: 'a', api_key: 'k1' }, { user: 'b', api_key: 'k2' }]);
    expect(out).toEqual([
      { user: 'a', api_key: REDACTED },
      { user: 'b', api_key: REDACTED },
    ]);
  });

  it('redacts a token that is only a value, under a harmless key', () => {
    expect(redact({ note: 'used ghp_0123456789abcdefghijABCDEFGHIJ' })).toEqual({
      note: `used ${REDACTED}`,
    });
  });

  it('reports a cycle instead of recursing forever', () => {
    const node: Record<string, unknown> = { name: 'a' };
    node.self = node;

    expect(redact(node)).toEqual({ name: 'a', self: '[circular]' });
  });

  it('expands a shared reference twice rather than calling it circular', () => {
    const shared = { id: 1 };
    expect(redact({ a: shared, b: shared })).toEqual({ a: { id: 1 }, b: { id: 1 } });
  });

  it('stops at the depth limit', () => {
    let deep: Record<string, unknown> = { leaf: 'x' };
    for (let i = 0; i < 10; i++) deep = { next: deep };

    const out = redact(deep, { maxDepth: 3 });
    const walk = (value: unknown): string => {
      if (typeof value === 'string') return value;
      return walk((value as Record<string, unknown>).next);
    };
    expect(walk(out)).toBe('[max depth]');
  });

  it('summarises a long array instead of copying it', () => {
    const out = redact(Array.from({ length: 100 }, (_, i) => i), { maxArray: 3 });
    expect(out).toEqual([0, 1, 2, '[+97 more]']);
  });

  it('survives a getter that throws', () => {
    const hostile = {
      ok: 1,
      get boom(): string {
        throw new Error('nope');
      },
    };

    expect(redact(hostile)).toEqual({ ok: 1, boom: '[unreadable]' });
  });

  it('turns a function, a symbol and a bigint into something JSON-safe', () => {
    const out = redact({ fn: () => 1, sym: Symbol('s'), big: 10n, nan: Number.NaN });
    expect(out).toEqual({ fn: '[function]', sym: 'Symbol(s)', big: '10n', nan: 'NaN' });
  });

  it('reads a Map and a Set', () => {
    const out = redact({
      map: new Map([['token', 'secret-value'], ['ok', 1]]),
      set: new Set([1, 2]),
    });
    expect(out).toEqual({ map: { token: REDACTED, ok: 1 }, set: [1, 2] });
  });

  it('serialises a Date and leaves null alone', () => {
    expect(redact({ at: new Date('2026-12-22T00:00:00Z'), nothing: null })).toEqual({
      at: '2026-12-22T00:00:00.000Z',
      nothing: null,
    });
  });

  it('never throws, whatever it is handed', () => {
    const hostile = new Proxy(
      {},
      {
        ownKeys() {
          throw new Error('no keys for you');
        },
      },
    );

    expect(() => redact(hostile)).not.toThrow();
    expect(redact(hostile)).toBe('[unserialisable]');
  });
});

describe('serialiseError', () => {
  it('keeps name, message, stack and code, with the strings redacted', () => {
    const error = Object.assign(new TypeError('failed for ghp_0123456789abcdefghijABCDEFGHIJ'), {
      code: 'E_AUTH',
    });
    error.stack = 'TypeError: failed\n  at call (Bearer abc123def456)';

    const out = serialiseError(error);

    expect(out.name).toBe('TypeError');
    expect(out.message).toBe(`failed for ${REDACTED}`);
    expect(out.code).toBe('E_AUTH');
    expect(out.stack).toContain(`Bearer ${REDACTED}`);
  });

  it('copes with an error that has no stack', () => {
    const error = new Error('plain');
    delete error.stack;
    expect(serialiseError(error)).toEqual({ name: 'Error', message: 'plain' });
  });
});
