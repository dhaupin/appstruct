/**
 * @creadev.org/server
 *
 * HTTP server utilities - Request/Response, middleware.
 *
 * EXAMPLES:
 * ```typescript
 * import { createServer, json, cors } from '@creadev.org/server';
 *
 * const app = createServer({ port: 3456 });
 * app.use(json());
 * app.get('/api', (req) => ({ ok: true }));
 * ```
 * ============================================================================
 */

import {
  RateLimiter,
  buildCorsHeaders,
  getClientIP,
  getCsp,
  getSecurityHeaders,
} from '@creadev.org/security';

// ============================================================================
// TYPES
// ============================================================================

export interface ServerOptions {
  /** Port (default: 3456) */
  port?: number;
  /** Host (default: '0.0.0.0') */
  host?: string;
}

export interface Request {
  method: string;
  url: string;
  path: string;
  headers: Record<string, string>;
  body: unknown;
  query: Record<string, string>;
  params: Record<string, string>;
}

export interface Response {
  status: number;
  body: unknown;
  headers: Record<string, string>;
}

/**
 * What a transport passes to a handler alongside the request. Both members are
 * opaque here: `env` is a binding set, `ctx` is a runtime's execution context,
 * and this package has no opinion about either.
 */
export interface HandlerContext<Env = unknown, Ctx = unknown> {
  readonly env: Env;
  readonly ctx: Ctx;
}

export type Handler = (req: Request, context: HandlerContext) => Response | Promise<Response>;
export type Middleware = (req: Request, next: () => Response) => Response;

const EMPTY_CONTEXT: HandlerContext = { env: undefined, ctx: undefined };

export interface RouteMatch {
  readonly handler: Handler;
  readonly pattern: string;
  readonly params: Record<string, string>;
}

/**
 * Match one path against one pattern. `:name` captures a segment; everything
 * else is exact. A trailing slash is ignored, because `/items/` and `/items`
 * are the same resource to everyone except a string comparison.
 */
export function matchPath(path: string, pattern: string): Record<string, string> | null {
  const actual = trimTrailingSlash(path).split('/');
  const expected = trimTrailingSlash(pattern).split('/');
  if (actual.length !== expected.length) return null;

  const params: Record<string, string> = {};
  for (let i = 0; i < expected.length; i++) {
    const segment = expected[i]!;
    if (segment.startsWith(':')) {
      const value = actual[i] ?? '';
      if (value === '') return null;
      params[segment.slice(1)] = decodeURIComponent(value);
      continue;
    }
    if (segment !== actual[i]) return null;
  }
  return params;
}

function trimTrailingSlash(value: string): string {
  return value.length > 1 && value.endsWith('/') ? value.slice(0, -1) : value;
}

// ============================================================================
// MIDDLEWARE
// ============================================================================

/** JSON body parser middleware */
export function json(options?: { limit?: string }) {
  return function jsonMiddleware(req: Request): Response {
    try {
      if (req.body && typeof req.body === 'string') {
        req.body = JSON.parse(req.body);
      }
    } catch {
      return { status: 400, body: { error: 'Invalid JSON' }, headers: {} };
    }
    return { status: 200, body: null, headers: {} };
  };
}

export interface CorsMiddlewareOptions {
  /**
   * An allowlist. Omitted sends no `Access-Control-Allow-Origin`, so a browser
   * on another origin cannot read the response; `'*'` opens it to every origin
   * and has to be asked for.
   */
  origin?: string | string[];
  allowHeaders?: string;
  allowMethods?: string | string[];
}

/**
 * CORS middleware, on `security`'s allowlist rather than a literal echo.
 *
 * The default is closed: with no `origin` configured the response carries no
 * `Access-Control-Allow-Origin`, so a browser on another origin cannot read it.
 * That reverses what this middleware did before 0.6.0, which was `*` - a
 * wildcard nobody chose, on every route that mounted it. `origin: '*'` is how a
 * caller asks for that. An allowlisted origin is matched exactly and gets
 * `Vary: Origin`; a disallowed one omits the header instead of echoing whatever
 * the request asked for.
 */
export function cors(options: CorsMiddlewareOptions = {}) {
  return function corsMiddleware(req: Request): Response {
    return {
      status: 204,
      body: null,
      headers: buildCorsHeaders(req.headers ?? {}, {
        // `security` takes the allowlist as a comma-separated string; an origin
        // never contains a comma, so joining is exact.
        allowedOrigins: Array.isArray(options.origin)
          ? options.origin.join(',')
          : options.origin,
        allowHeaders: options.allowHeaders,
        allowMethods: options.allowMethods,
      }),
    };
  };
}

export interface HelmetOptions {
  /** CSP sources to add to `security`'s safe defaults; `false` omits the header. */
  csp?: Parameters<typeof getCsp>[0] | false;
}

/**
 * Security headers middleware.
 *
 * The header set is `security`'s, which is the point: it drops
 * `X-XSS-Protection` (the legacy auditor it enables has its own XSS bugs and
 * every browser that honours it also honours CSP) and it ships a CSP instead,
 * which this middleware never did.
 */
export function helmet(options: HelmetOptions = {}) {
  return function helmetMiddleware(_req: Request): Response {
    const headers: Record<string, string> = { ...getSecurityHeaders() };
    if (options.csp !== false) {
      headers['Content-Security-Policy'] = getCsp(options.csp ?? {});
    }
    return { status: 204, body: null, headers };
  };
}

export interface RateLimitMiddlewareOptions {
  maxRequests: number;
  windowMs: number;
  /**
   * The headers a proxy you control sets with the client address, in order of
   * trust. Omitted means `security`'s default, which is `CF-Connecting-IP` only:
   * `X-Forwarded-For` is client-controlled unless something overwrites it, and a
   * limiter keyed on a forged header has no limit at all.
   */
  clientIpHeaders?: readonly string[];
  /**
   * What a request is counted against. Defaults to the client IP, falling back to
   * the path when no trusted header is present, so one client cannot spend every
   * route's budget by walking paths.
   */
  key?: (req: Request) => string;
}

/**
 * Rate limit middleware, on `security`'s limiter.
 *
 * The limiter this replaces counted per path in an array it never bounded, so a
 * scanner with a thousand URLs kept a thousand arrays alive, and a single client
 * got a fresh budget per path. `RateLimiter` counts per key with a window that
 * resets, and reports `retryAfter` so the refusal can say when to come back.
 */
export function rateLimit(options: RateLimitMiddlewareOptions) {
  const limiter = new RateLimiter({
    maxRequests: options.maxRequests,
    windowMs: options.windowMs,
  });
  const keyOf =
    options.key ??
    ((req: Request) =>
      getClientIP(req.headers ?? {}, { headers: options.clientIpHeaders }) ?? req.path);

  return function rateLimitMiddleware(req: Request): Response | undefined {
    const result = limiter.check(keyOf(req));
    if (result.allowed) return undefined;

    return {
      status: 429,
      body: { error: 'Rate limit exceeded' },
      headers: { 'Retry-After': String(result.retryAfter ?? 1) },
    };
  };
}

// ============================================================================
// ROUTER
// ============================================================================

type RouteHandler = {
  handler: Handler;
  middleware: Middleware[];
};

export class Router {
  private routes: Map<string, RouteHandler>;
  private middleware: Middleware[];

  constructor() {
    this.routes = new Map();
    this.middleware = [];
  }

  /** Add middleware */
  use(fn: Middleware): this {
    this.middleware.push(fn);
    return this;
  }

  /** Add route */
  on(method: string, path: string, handler: Handler): this {
    this.routes.set(`${method}:${path}`, { handler, middleware: [] });
    return this;
  }

  /** GET route */
  get(path: string, handler: Handler): this {
    return this.on('GET', path, handler);
  }

  /** POST route */
  post(path: string, handler: Handler): this {
    return this.on('POST', path, handler);
  }

  /** PUT route */
  put(path: string, handler: Handler): this {
    return this.on('PUT', path, handler);
  }

  /** DELETE route */
  delete(path: string, handler: Handler): this {
    return this.on('DELETE', path, handler);
  }

  /** Find the route for a method and path, with its path params. */
  match(method: string, path: string): RouteMatch | null {
    for (const [key, route] of this.routes) {
      const separator = key.indexOf(':');
      if (key.slice(0, separator) !== method) continue;
      const pattern = key.slice(separator + 1);
      const params = matchPath(path, pattern);
      if (params) return { handler: route.handler, pattern, params };
    }
    return null;
  }

  /** Every method that has a route for this path, for a 405 and a preflight. */
  allowedMethods(path: string): string[] {
    const methods = new Set<string>();
    for (const key of this.routes.keys()) {
      const separator = key.indexOf(':');
      if (matchPath(path, key.slice(separator + 1))) methods.add(key.slice(0, separator));
    }
    return [...methods].sort();
  }

  /** Handle request */
  handle(req: Request, context: HandlerContext = EMPTY_CONTEXT): Response | Promise<Response> {
    // Apply global middleware
    for (const fn of this.middleware) {
      const result = fn(req, () => ({ status: 200, body: null, headers: {} }));
      if (result.status !== 200) return result;
    }

    const match = this.match(req.method, req.path);
    if (!match) {
      const allowed = this.allowedMethods(req.path);
      if (allowed.length > 0) {
        return { status: 405, body: { error: 'Method not allowed' }, headers: { Allow: allowed.join(', ') } };
      }
      return { status: 404, body: { error: 'Not found' }, headers: {} };
    }

    return match.handler({ ...req, params: match.params }, context);
  }
}

// ============================================================================
// SERVER
// ============================================================================

export function createServer(options: ServerOptions = {}) {
  const router = new Router();
  const port = options.port ?? 3456;
  const host = options.host ?? '0.0.0.0';

  return {
    router,
    
    use(fn: Middleware) {
      router.use(fn);
      return this;
    },

    get(path: string, handler: Handler) {
      router.get(path, handler);
      return this;
    },

    post(path: string, handler: Handler) {
      router.post(path, handler);
      return this;
    },

    put(path: string, handler: Handler) {
      router.put(path, handler);
      return this;
    },

    delete(path: string, handler: Handler) {
      router.delete(path, handler);
      return this;
    },

    async listen() {
      // In Node.js, would start http server here
      // For browser, this is a no-op or would use fetch
      console.log(`Server listening on ${host}:${port}`);
      return { host, port };
    },
  };
}

// ============================================================================
// UTILS
// ============================================================================

/** Parse query string */
export function parseQuery(url: string): Record<string, string> {
  const params: Record<string, string> = {};
  const qs = url.split('?')[1];
  if (!qs) return params;
  
  for (const pair of qs.split('&')) {
    const [key, value] = pair.split('=');
    params[decodeURIComponent(key)] = decodeURIComponent(value ?? '');
  }
  return params;
}

/** Parse path params */
export function parseParams(path: string, pattern: string): Record<string, string> {
  const params: Record<string, string> = {};
  const pathParts = path.split('/');
  const patternParts = pattern.split('/');
  
  for (let i = 0; i < patternParts.length; i++) {
    if (patternParts[i]?.startsWith(':')) {
      const key = patternParts[i].slice(1);
      params[key] = pathParts[i] ?? '';
    }
  }
  return params;
}