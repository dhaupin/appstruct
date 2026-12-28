import { describe, it, expect } from 'vitest';
import { cors, helmet, json, rateLimit, type Request } from '../src/index';

function request(overrides: Partial<Request> = {}): Request {
  return {
    method: 'GET',
    url: '/',
    path: '/',
    headers: {},
    body: null,
    query: {},
    params: {},
    ...overrides,
  };
}

describe('json', () => {
  it('parses a string body in place', () => {
    const req = request({ body: '{"a":1}' });
    expect(json()(req)).toMatchObject({ status: 200 });
    expect(req.body).toEqual({ a: 1 });
  });

  it('refuses a body that is not JSON', () => {
    const res = json()(request({ body: '{not json' }));
    expect(res.status).toBe(400);
  });
});

describe('cors', () => {
  it('sends no origin when it has no allowlist', () => {
    const res = cors()(request());
    expect(res.headers['Access-Control-Allow-Origin']).toBeUndefined();
  });

  it('opens to every origin only when asked with a wildcard', () => {
    const res = cors({ origin: '*' })(request({ headers: { origin: 'https://any.example' } }));
    expect(res.headers['Access-Control-Allow-Origin']).toBe('*');
    expect(res.headers.Vary).toBeUndefined();
  });

  it('echoes an allowlisted origin and marks the response varied', () => {
    const res = cors({ origin: 'https://app.example' })(
      request({ headers: { origin: 'https://app.example' } }),
    );
    expect(res.headers['Access-Control-Allow-Origin']).toBe('https://app.example');
    expect(res.headers.Vary).toBe('Origin');
  });

  it('accepts an array allowlist', () => {
    const res = cors({ origin: ['https://a.example', 'https://b.example'] })(
      request({ headers: { origin: 'https://b.example' } }),
    );
    expect(res.headers['Access-Control-Allow-Origin']).toBe('https://b.example');
  });

  it('omits the header for an origin it was not given, rather than echoing it', () => {
    const res = cors({ origin: 'https://app.example' })(
      request({ headers: { origin: 'https://evil.example' } }),
    );
    expect(res.headers['Access-Control-Allow-Origin']).toBeUndefined();
  });
});

describe('helmet', () => {
  it('ships a CSP that refuses plugins and inline base tags', () => {
    const res = helmet()(request());
    const csp = res.headers['Content-Security-Policy'];
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
  });

  it('drops the legacy XSS auditor, which is what security decided', () => {
    const res = helmet()(request());
    expect(res.headers['X-XSS-Protection']).toBeUndefined();
    expect(res.headers['X-Content-Type-Options']).toBe('nosniff');
    expect(res.headers['X-Frame-Options']).toBe('DENY');
  });

  it('can omit the CSP without losing the rest', () => {
    const res = helmet({ csp: false })(request());
    expect(res.headers['Content-Security-Policy']).toBeUndefined();
    expect(res.headers['X-Frame-Options']).toBe('DENY');
  });
});

describe('rateLimit', () => {
  it('allows the budget and then refuses with a Retry-After', () => {
    const limit = rateLimit({ maxRequests: 2, windowMs: 60_000 });
    const req = request({ headers: { 'cf-connecting-ip': '203.0.113.7' } });

    expect(limit(req)).toBeUndefined();
    expect(limit(req)).toBeUndefined();

    const refused = limit(req);
    expect(refused?.status).toBe(429);
    expect(Number(refused?.headers['Retry-After'])).toBeGreaterThan(0);
  });

  it('gives each client its own budget', () => {
    const limit = rateLimit({ maxRequests: 1, windowMs: 60_000 });
    const first = request({ headers: { 'cf-connecting-ip': '203.0.113.7' } });
    const second = request({ headers: { 'cf-connecting-ip': '198.51.100.9' } });

    expect(limit(first)).toBeUndefined();
    expect(limit(first)?.status).toBe(429);
    expect(limit(second)).toBeUndefined();
  });

  it('falls back to the path when no client header is present', () => {
    const limit = rateLimit({ maxRequests: 1, windowMs: 60_000 });
    expect(limit(request({ path: '/a' }))).toBeUndefined();
    expect(limit(request({ path: '/a' }))?.status).toBe(429);
    expect(limit(request({ path: '/b' }))).toBeUndefined();
  });

  it('ignores a forwarded header it was not told to trust', () => {
    const limit = rateLimit({ maxRequests: 1, windowMs: 60_000 });
    const forged = request({ headers: { 'x-forwarded-for': '203.0.113.7' } });
    const alsoForged = request({ headers: { 'x-forwarded-for': '198.51.100.9' } });

    expect(limit(forged)).toBeUndefined();
    // Same path, and the forged header is not a key: the second request is refused.
    expect(limit(alsoForged)?.status).toBe(429);
  });

  it('counts per client once the caller names its proxy header', () => {
    const limit = rateLimit({
      maxRequests: 1,
      windowMs: 60_000,
      clientIpHeaders: ['x-forwarded-for'],
    });
    expect(limit(request({ headers: { 'x-forwarded-for': '203.0.113.7' } }))).toBeUndefined();
    expect(
      limit(request({ headers: { 'x-forwarded-for': '198.51.100.9' } })),
    ).toBeUndefined();
  });

  it('takes a key function when the caller knows better', () => {
    const limit = rateLimit({
      maxRequests: 1,
      windowMs: 60_000,
      key: (req) => String(req.headers.authorization ?? 'anonymous'),
    });
    const alice = request({ headers: { authorization: 'Bearer a' } });
    const bob = request({ headers: { authorization: 'Bearer b' } });

    expect(limit(alice)).toBeUndefined();
    expect(limit(alice)?.status).toBe(429);
    expect(limit(bob)).toBeUndefined();
  });
});
