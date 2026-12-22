/**
 * @creadev.org/api
 *
 * An HTTP client with retries, on `qos`'s retry and timeout rather than a second
 * copy of them.
 *
 * What a retry policy has to get right, and this one did not:
 *
 * - **Retry what is worth retrying.** The old loop retried only on a thrown
 *   error, and `fetch` does not throw on a 503. A server error was returned to
 *   the caller on the first attempt, so the client had retries and never used
 *   them for the case that matters.
 * - **Do not retry an answer.** A 404 or a 422 will not become a 200, and
 *   retrying it costs the caller three round trips and the server three writes.
 * - **Wait as long as the server asked.** `Retry-After` is the server telling
 *   you when it will be ready; exponential backoff is a guess. `qos`'s
 *   `delayFor` hook carries the answer through.
 * - **Leave no timer armed.** `qos`'s `fetchWithTimeout` owns the abort and its
 *   cleanup.
 */

import { withRetry } from '@creadev.org/qos/retry';
import { fetchWithTimeout } from '@creadev.org/qos/timeout';

// ============================================================================
// TYPES
// ============================================================================

export interface ApiOptions {
  /** Base URL */
  baseUrl?: string;
  /** Default headers */
  headers?: Record<string, string>;
  /** Timeout in ms */
  timeout?: number;
  /** Max retries */
  retries?: number;
  /** Retry delay in ms */
  retryDelay?: number;
}

export interface ApiRequest {
  method?: string;
  path: string;
  body?: unknown;
  headers?: Record<string, string>;
}

export interface ApiResponse<T = unknown> {
  ok: boolean;
  status: number;
  data?: T;
  error?: string;
}

// ============================================================================
// API CLIENT
// ============================================================================

/** A status worth another attempt: the server is busy or broken, not wrong about us. */
const isRetryableStatus = (status: number): boolean => status === 429 || status >= 500;

/**
 * Parse a `Retry-After` header, in either form the spec allows.
 *
 * @returns milliseconds to wait, or `null` when the header is absent or unusable.
 */
export function parseRetryAfter(value: string | null, now: number = Date.now()): number | null {
  if (!value) return null;

  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed) * 1000;

  const at = Date.parse(trimmed);
  if (Number.isNaN(at)) return null;
  return Math.max(0, at - now);
}

/** A transport failure: no answer at all, which is always worth another attempt. */
const isNetworkError = (error: unknown): boolean => {
  if (!(error instanceof Error)) return false;
  const name = error.name;
  return name === 'TypeError' || name === 'AbortError' || name === 'TimeoutError';
};

/** A response that is worth retrying, carrying what the caller would have seen. */
class RetryableStatusError extends Error {
  constructor(
    readonly status: number,
    readonly data: unknown,
    readonly retryAfterMs: number | null,
  ) {
    super(`HTTP ${status}`);
    this.name = 'RetryableStatusError';
  }
}

export class ApiClient {
  private baseUrl: string;
  private defaultHeaders: Record<string, string>;
  private timeout: number;
  private retries: number;
  private retryDelay: number;

  constructor(options: ApiOptions = {}) {
    this.baseUrl = options.baseUrl ?? '';
    this.defaultHeaders = options.headers ?? {};
    this.timeout = options.timeout ?? 30000;
    this.retries = options.retries ?? 3;
    this.retryDelay = options.retryDelay ?? 1000;
  }

  /** Make request */
  async request<T>(req: ApiRequest): Promise<ApiResponse<T>> {
    const url = req.path.startsWith('http') ? req.path : `${this.baseUrl}${req.path}`;
    const headers = { ...this.defaultHeaders, ...req.headers };

    if (req.body && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }

    const attempt = async (): Promise<ApiResponse<T>> => {
      const response = await fetchWithTimeout(url, {
        method: req.method ?? 'GET',
        headers,
        body: req.body ? JSON.stringify(req.body) : undefined,
        timeoutMs: this.timeout,
      });

      const data = await response.json().catch(() => undefined);

      if (isRetryableStatus(response.status)) {
        throw new RetryableStatusError(
          response.status,
          data,
          parseRetryAfter(response.headers.get('retry-after')),
        );
      }

      return { ok: response.ok, status: response.status, data: data as T };
    };

    try {
      return await withRetry(attempt, {
        retries: this.retries,
        baseDelayMs: this.retryDelay,
        retryableErrors: (error) =>
          error instanceof RetryableStatusError || isNetworkError(error),
        delayFor: (error, _attempt, computed) =>
          error instanceof RetryableStatusError && error.retryAfterMs !== null
            ? error.retryAfterMs
            : computed,
      });
    } catch (err) {
      // The last attempt's status is more useful than a 0: a 503 that ran out of
      // retries is still a 503 the caller may want to report or cache.
      if (err instanceof RetryableStatusError) {
        return { ok: false, status: err.status, data: err.data as T, error: err.message };
      }
      return { ok: false, status: 0, error: (err as Error)?.message };
    }
  }

  /** GET */
  async get<T>(path: string, headers?: Record<string, string>): Promise<ApiResponse<T>> {
    return this.request<T>({ method: 'GET', path, headers });
  }

  /** POST */
  async post<T>(path: string, body: unknown, headers?: Record<string, string>): Promise<ApiResponse<T>> {
    return this.request<T>({ method: 'POST', path, body, headers });
  }

  /** PUT */
  async put<T>(path: string, body: unknown, headers?: Record<string, string>): Promise<ApiResponse<T>> {
    return this.request<T>({ method: 'PUT', path, body, headers });
  }

  /** DELETE */
  async delete<T>(path: string, headers?: Record<string, string>): Promise<ApiResponse<T>> {
    return this.request<T>({ method: 'DELETE', path, headers });
  }

  /** PATCH */
  async patch<T>(path: string, body: unknown, headers?: Record<string, string>): Promise<ApiResponse<T>> {
    return this.request<T>({ method: 'PATCH', path, body, headers });
  }
}

// ============================================================================
// FACTORY
// ============================================================================

export function createApi(options?: ApiOptions): ApiClient {
  return new ApiClient(options);
}

// ============================================================================
// DEFAULT CLIENT
// ============================================================================

const defaultClient = new ApiClient();

/** GET request */
export async function get<T>(path: string, options?: ApiOptions): Promise<ApiResponse<T>> {
  const client = options?.baseUrl ? createApi(options) : defaultClient;
  return client.get<T>(path);
}

/** POST request */
export async function post<T>(path: string, body: unknown, options?: ApiOptions): Promise<ApiResponse<T>> {
  const client = options?.baseUrl ? createApi(options) : defaultClient;
  return client.post<T>(path, body);
}

/** PUT request */
export async function put<T>(path: string, body: unknown, options?: ApiOptions): Promise<ApiResponse<T>> {
  const client = options?.baseUrl ? createApi(options) : defaultClient;
  return client.put<T>(path, body);
}

/** DELETE request */
export async function del<T>(path: string, options?: ApiOptions): Promise<ApiResponse<T>> {
  const client = options?.baseUrl ? createApi(options) : defaultClient;
  return client.delete<T>(path);
}