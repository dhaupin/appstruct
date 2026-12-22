import { describe, expect, it, vi } from 'vitest';
import { Router, createServer } from './index.js';
import { createFetchHandler } from './fetch.js';

function fixture() {
  const app = createServer();
  app.get('/health', () => ({ status: 200, body: { ok: true }, headers: {} }));
  app.post('/echo', (req) => ({ status: 201, body: { received: req.body, query: req.query }, headers: {} }));
  app.get('/items/:id', (req) => ({ status: 200, body: { id: req.params.id }, headers: {} }));
  return app;
}

const handler = () => createFetchHandler(fixture());

describe('createFetchHandler', () => {
  it('routes a GET through a real Request', async () => {
    const response = await handler()(new Request('https://example.test/health'));

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(await response.json()).toEqual({ ok: true });
  });

  it('parses a JSON body and the query string for a POST', async () => {
    const response = await handler()(
      new Request('https://example.test/echo?dry=1', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ hello: 'world' }),
      }),
    );

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ received: { hello: 'world' }, query: { dry: '1' } });
  });

  it('captures a path param', async () => {
    const response = await handler()(new Request('https://example.test/items/42'));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ id: '42' });
  });

  it('refuses a body that is not the JSON it claims to be', async () => {
    const response = await handler()(
      new Request('https://example.test/echo', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{ nope',
      }),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'Invalid JSON' });
  });

  it('answers a preflight without running a handler', async () => {
    const onRequest = vi.fn(() => ({ status: 200, body: null, headers: {} }));
    const app = new Router();
    app.get('/items', onRequest);
    app.post('/items', onRequest);

    const response = await createFetchHandler(app)(
      new Request('https://example.test/items', {
        method: 'OPTIONS',
        headers: {
          origin: 'https://client.test',
          'access-control-request-method': 'POST',
          'access-control-request-headers': 'authorization, content-type',
        },
      }),
    );

    expect(response.status).toBe(204);
    expect(response.headers.get('allow')).toBe('GET, POST');
    expect(response.headers.get('access-control-allow-methods')).toBe('GET, POST');
    expect(response.headers.get('access-control-allow-headers')).toBe('authorization, content-type');
    // Origin policy is security's decision, not the transport's.
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
    expect(onRequest).not.toHaveBeenCalled();
  });

  it('answers a plain OPTIONS probe with Allow and no preflight headers', async () => {
    const response = await handler()(new Request('https://example.test/health', { method: 'OPTIONS' }));

    expect(response.status).toBe(204);
    expect(response.headers.get('allow')).toBe('GET');
    expect(response.headers.get('access-control-allow-methods')).toBeNull();
  });

  it('returns 405 with Allow when the path exists for another method', async () => {
    const response = await handler()(new Request('https://example.test/health', { method: 'DELETE' }));

    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toBe('GET');
    expect(await response.json()).toEqual({ error: 'Method not allowed' });
  });

  it('returns 404 for a missing route instead of throwing', async () => {
    const response = await handler()(new Request('https://example.test/nope'));

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: 'Not found' });
  });

  it('passes env and ctx to the handler', async () => {
    const app = new Router();
    app.get('/binding', (_req, context) => ({
      status: 200,
      body: { value: (context.env as { VALUE: string }).VALUE, hasCtx: context.ctx !== undefined },
      headers: {},
    }));

    const response = await createFetchHandler(app)(new Request('https://example.test/binding'), { VALUE: 'from-env' }, {
      waitUntil: () => undefined,
    });

    expect(await response.json()).toEqual({ value: 'from-env', hasCtx: true });
  });

  it('strips a mount prefix', async () => {
    const response = await createFetchHandler(fixture(), { basePath: '/api' })(
      new Request('https://example.test/api/items/7'),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ id: '7' });
  });

  it('turns a thrown handler into a 500 that leaks nothing', async () => {
    const app = new Router();
    app.get('/boom', () => {
      throw new Error('secret token is hunter2');
    });

    const response = await createFetchHandler(app)(new Request('https://example.test/boom'));

    expect(response.status).toBe(500);
    const text = await response.text();
    expect(text).not.toContain('hunter2');
    expect(JSON.parse(text)).toEqual({ error: 'Internal server error' });
  });

  it('passes a real Response straight through', async () => {
    const app = new Router();
    app.get('/stream', () => new Response('raw', { status: 202, headers: { 'x-raw': '1' } }));

    const response = await createFetchHandler(app)(new Request('https://example.test/stream'));

    expect(response.status).toBe(202);
    expect(response.headers.get('x-raw')).toBe('1');
    expect(await response.text()).toBe('raw');
  });

  it('refuses an app that has no router', () => {
    expect(() => createFetchHandler({} as never)).toThrow(/needs a Router/);
  });
});

describe('Router.match', () => {
  it('ignores a trailing slash', () => {
    const app = new Router();
    app.get('/items', () => ({ status: 200, body: null, headers: {} }));

    expect(app.match('GET', '/items/')?.params).toEqual({});
    expect(app.match('GET', '/items')?.params).toEqual({});
  });

  it('does not match a param against an empty segment', () => {
    const app = new Router();
    app.get('/items/:id', () => ({ status: 200, body: null, headers: {} }));

    expect(app.match('GET', '/items/')).toBeNull();
  });

  it('decodes a captured segment', () => {
    const app = new Router();
    app.get('/files/:name', () => ({ status: 200, body: null, headers: {} }));

    expect(app.match('GET', '/files/a%20b.txt')?.params.name).toBe('a b.txt');
  });

  it('lists the methods a path answers', () => {
    const app = new Router();
    app.get('/items', () => ({ status: 200, body: null, headers: {} }));
    app.put('/items', () => ({ status: 200, body: null, headers: {} }));
    app.get('/other', () => ({ status: 200, body: null, headers: {} }));

    expect(app.allowedMethods('/items')).toEqual(['GET', 'PUT']);
    expect(app.allowedMethods('/missing')).toEqual([]);
  });
});
