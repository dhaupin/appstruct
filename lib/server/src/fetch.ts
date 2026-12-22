/**
 * `@creadev.org/server/fetch`
 *
 * The transport that turns the route table into something a runtime can call.
 * Cloudflare Workers and Pages Functions, Bun and Deno all hand a handler a Web
 * `Request` and expect a Web `Response`; none of them gives you a socket, which
 * is why `listen()` could not be one.
 *
 *   export const fetch = createFetchHandler(app);
 *
 * What this owns: the mapping from a `Request` to a route, the body parse, the
 * status codes for "no such route" and "not that method", and the preflight.
 * What it does not own: origin policy, auth, rate limits and persistence. An
 * `Access-Control-Allow-Origin` header is a decision about who may read the
 * response, and that decision belongs to `@creadev.org/security`, not here.
 */

import { Router, type Handler, type HandlerContext, type Response as ServerResponse } from './index.js';

export interface FetchHandlerOptions {
  /**
   * Strip this prefix from the request path before matching. Cloudflare Pages
   * Functions mount at `/api`, so a route written as `/health` lives at
   * `/api/health`.
   */
  basePath?: string;
}

/** The shape a runtime calls: `fetch(request, env, ctx)`. */
export type FetchHandler<Env = unknown, Ctx = unknown> = (
  request: Request,
  env?: Env,
  ctx?: Ctx,
) => Promise<Response>;

/** A JSON response with the status a caller asked for. */
function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
  });
}

function isWebResponse(value: unknown): value is Response {
  return typeof Response !== 'undefined' && value instanceof Response;
}

/** Turn the package's plain response into a Web `Response`. */
function toWebResponse(result: ServerResponse | Response): Response {
  if (isWebResponse(result)) return result;

  const headers = { ...result.headers };
  const hasType = Object.keys(headers).some((key) => key.toLowerCase() === 'content-type');
  const empty = result.body === null || result.body === undefined || result.status === 204 || result.status === 304;

  if (empty) return new Response(null, { status: result.status, headers });
  if (typeof result.body === 'string') {
    if (!hasType) headers['content-type'] = 'text/plain; charset=utf-8';
    return new Response(result.body, { status: result.status, headers });
  }
  if (!hasType) headers['content-type'] = 'application/json; charset=utf-8';
  return new Response(JSON.stringify(result.body), { status: result.status, headers });
}

function stripBase(path: string, basePath: string | undefined): string {
  if (!basePath) return path;
  const base = basePath.endsWith('/') ? basePath.slice(0, -1) : basePath;
  if (base === '') return path;
  if (path === base) return '/';
  return path.startsWith(`${base}/`) ? path.slice(base.length) : path;
}

/**
 * Build the handler a runtime calls. Accepts a `Router` or anything with one,
 * so `createServer()` and a bare `new Router()` both work.
 */
export function createFetchHandler<Env = unknown, Ctx = unknown>(
  app: Router | { router: Router },
  options: FetchHandlerOptions = {},
): FetchHandler<Env, Ctx> {
  const router = app instanceof Router ? app : app.router;
  if (!router || typeof router.match !== 'function') {
    throw new Error('server: createFetchHandler needs a Router, or an object with one');
  }

  return async (request, env, ctx) => {
    const url = new URL(request.url);
    const path = stripBase(url.pathname, options.basePath);
    const method = request.method.toUpperCase();

    if (method === 'OPTIONS') {
      const allowed = router.allowedMethods(path);
      if (allowed.length === 0) return json(404, { error: 'Not found' });

      const headers: Record<string, string> = { Allow: allowed.join(', ') };
      // Only when this is a preflight, so a plain OPTIONS probe stays a plain
      // OPTIONS probe. The origin itself is not echoed: that is security's call.
      if (request.headers.get('access-control-request-method')) {
        headers['Access-Control-Allow-Methods'] = allowed.join(', ');
        const requested = request.headers.get('access-control-request-headers');
        if (requested) headers['Access-Control-Allow-Headers'] = requested;
      }
      return new Response(null, { status: 204, headers });
    }

    const match = router.match(method, path);
    if (!match) {
      const allowed = router.allowedMethods(path);
      if (allowed.length > 0) {
        return json(405, { error: 'Method not allowed' }, { Allow: allowed.join(', ') });
      }
      return json(404, { error: 'Not found' });
    }

    let body: unknown = null;
    if (method !== 'GET' && method !== 'HEAD') {
      const text = await request.text();
      if (text.length > 0) {
        const contentType = request.headers.get('content-type') ?? '';
        if (contentType.includes('json')) {
          try {
            body = JSON.parse(text);
          } catch {
            return json(400, { error: 'Invalid JSON' });
          }
        } else {
          body = text;
        }
      }
    }

    const serverRequest = {
      method,
      url: request.url,
      path,
      headers: Object.fromEntries(request.headers),
      body,
      query: Object.fromEntries(url.searchParams),
      params: match.params,
    };
    const context: HandlerContext<Env, Ctx> = { env: env as Env, ctx: ctx as Ctx };

    try {
      return toWebResponse(await (match.handler as Handler)(serverRequest, context));
    } catch {
      // A thrown handler is a bug in the app, not information for the caller:
      // the stack goes to the runtime's log, the response says nothing.
      return json(500, { error: 'Internal server error' });
    }
  };
}
