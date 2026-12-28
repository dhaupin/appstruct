/**
 * ============================================================================
 * CORS Headers Builder
 * ============================================================================
 *
 * PURPOSE:
 * Build CORS headers based on request origin.
 * Works in: Browser, Deno, Cloudflare Workers, Node.js
 *
 * USAGE:
 * ```typescript
 * import { buildCorsHeaders } from '@creadev.org/security';
 * 
 * // Web/Deno (from Request)
 * const headers = buildCorsHeaders(request);
 * 
 * // Node.js (from headers object)
 * const headers = buildCorsHeaders({ 'origin': 'https://example.com' });
 * ```
 * ============================================================================
 */

export interface CorsOptions {
  /**
   * Exact origins to echo, comma-separated or as an array. Omitted sends no
   * `Access-Control-Allow-Origin` at all; `'*'`, alone or in the list, allows
   * every origin and is the only way to get a wildcard.
   */
  allowedOrigins?: string | string[];
  /** Additional headers to allow */
  allowHeaders?: string;
  /** Methods to allow */
  allowMethods?: string | string[];
}

/** Default headers */
const DEFAULT_ALLOW_HEADERS = [
  'authorization',
  'x-client-info',
  'apikey',
  'content-type',
  'x-supabase-client-platform',
  'x-supabase-client-platform-version',
].join(', ');

const DEFAULT_ALLOW_METHODS = 'GET, POST, PUT, DELETE, PATCH, OPTIONS';

/**
 * Get origin from Request (Web) or Headers object (Node)
 */
function getOrigin(source: Request | Headers | Record<string, string> | undefined): string | null {
  if (!source) return null;
  
  // Web Request
  if (source instanceof Request) {
    return source.headers.get('origin');
  }
  
  // Headers object
  if (source instanceof Headers) {
    return source.get('origin');
  }
  
  // Plain object (Node)
  const lowerKey = Object.keys(source).find(k => k.toLowerCase() === 'origin');
  return lowerKey ? source[lowerKey] : null;
}

/**
 * Convert allowMethods to string
 */
function methodsToString(methods: string | string[] | undefined): string {
  if (!methods) return DEFAULT_ALLOW_METHODS;
  if (Array.isArray(methods)) return methods.join(', ');
  return methods;
}

/**
 * Build CORS headers
 * 
 * @param source - Request (Web), Headers (Deno), or plain object (Node)
 * @param options - CORS options
 */
export function buildCorsHeaders(
  source: Request | Headers | Record<string, string>,
  options: CorsOptions = {}
): Record<string, string> {
  const { allowedOrigins, allowHeaders } = options;
  const allowMethods = methodsToString(options.allowMethods);

  const origin = getOrigin(source);

  const baseHeaders: Record<string, string> = {
    'Access-Control-Allow-Headers': allowHeaders ?? DEFAULT_ALLOW_HEADERS,
    'Access-Control-Allow-Methods': allowMethods,
  };

  const allowedList = allowedOrigins
    ? (Array.isArray(allowedOrigins) ? allowedOrigins : allowedOrigins.split(','))
        .map(o => o.trim())
        .filter(Boolean)
    : [];

  // No allowlist: send no origin at all. A wildcard is a decision a caller makes
  // on purpose, not one a default makes for it - `*` lets any page read the
  // response, and a caller who never configured CORS never decided that. The
  // answer does not depend on Origin here, so there is nothing to Vary.
  if (allowedList.length === 0) return baseHeaders;

  // An explicit wildcard, alone or in a list, is the opt-in.
  if (allowedList.includes('*')) {
    return { ...baseHeaders, 'Access-Control-Allow-Origin': '*' };
  }

  if (origin && allowedList.includes(origin)) {
    return {
      ...baseHeaders,
      'Access-Control-Allow-Origin': origin,
      Vary: 'Origin',
    };
  }

  // Origin not allowed - omit the CORS origin header entirely.
  // Returning the literal 'null' would let sandboxed iframes (origin "null")
  // read the response; omitting the header makes the browser block the read.
  //
  // Vary is still required: the header set depends on Origin either way, and a
  // shared cache that keys only on the URL will hand the allowlisted origin's
  // response - ACAO and all - to the next caller.
  return { ...baseHeaders, Vary: 'Origin' };
}
