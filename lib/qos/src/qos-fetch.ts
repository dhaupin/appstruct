/**
 * ============================================================================
 * qosFetch - Combined retry + timeout in one
 * ============================================================================
 *
 * PURPOSE:
 * Convenience wrapper combining withRetry + fetchWithTimeout for common
 * fetch use cases.
 *
 * USAGE:
 * ```typescript
 * import { qosFetch } from '@creadev.org/qos';
 *
 * const res = await qosFetch('https://api.example.com/data', {
 *   retries: 3,
 *   baseDelayMs: 1000,
 *   timeout: 15000,
 * });
 * ```
 * ============================================================================
 */

import { withRetry } from './retry.js';
import { fetchWithTimeout, TimeoutOptions } from './timeout.js';

export interface QoSFetchOptions extends TimeoutOptions {
  /** Max retry attempts (default: 3) */
  retries?: number;
  /** Base delay in ms (default: 1000) */
  baseDelayMs?: number;
  /**
   * Max delay cap in ms for the computed backoff (default: 30000). A
   * `Retry-After` wait is the server's request, not a backoff guess, so it is
   * not capped by this; see `maxRetryAfterMs`.
   */
  maxDelayMs?: number;
  /** Retryable HTTP status codes */
  retryStatuses?: number[];
  /** Alias for TimeoutOptions.ms */
  timeout?: number;
  /**
   * Retry POST/PATCH too (default: false; they may not be idempotent). Refused
   * without `idempotencyKey`: a retried POST with no key is the double-charge
   * this option is meant to make safe, not to cause.
   */
  retryUnsafeMethods?: boolean;
  /**
   * A key sent on every attempt, so the provider collapses a retry onto the
   * first request. Required when retrying a non-idempotent method.
   */
  idempotencyKey?: string;
  /** Header the key travels in (default: `Idempotency-Key`). */
  idempotencyHeader?: string;
  /**
   * Longest wait a `Retry-After` may ask for (default: one hour). The header is
   * upstream-controlled: `Retry-After: 999999999` is thirty years, which Node
   * silently clamps to 24.8 days and the caller waits for. `Infinity` takes the
   * server at its word.
   */
  maxRetryAfterMs?: number;
}

/** Default retryable status codes */
const DEFAULT_RETRY_STATUSES = [408, 429, 500, 502, 503, 504];
const IDEMPOTENT_METHODS = new Set(['GET', 'HEAD', 'OPTIONS', 'PUT', 'DELETE']);
const DEFAULT_IDEMPOTENCY_HEADER = 'Idempotency-Key';
const DEFAULT_MAX_RETRY_AFTER_MS = 3_600_000;
// Printable ASCII without the control characters that would split a header.
const IDEMPOTENCY_KEY_SHAPE = /^[\x20-\x7e]{1,255}$/;

/** Parse `Retry-After` as delay-seconds or an HTTP date; `null` when unusable. */
function parseRetryAfter(value: string | null, capMs: number, now = Date.now()): number | null {
  if (!value) return null;

  const trimmed = value.trim();
  const seconds = /^\d+$/.test(trimmed) ? Number(trimmed) * 1000 : null;
  const wait = seconds ?? (() => {
    const at = Date.parse(trimmed);
    return Number.isNaN(at) ? null : Math.max(0, at - now);
  })();
  if (wait === null) return null;
  return Number.isFinite(wait) ? Math.min(wait, capMs) : capMs;
}

function idempotencyHeaders(
  init: RequestInit,
  key: string,
  headerName: string,
): Headers {
  if (!IDEMPOTENCY_KEY_SHAPE.test(key) || key.trim() !== key) {
    throw new RangeError('idempotencyKey must be 1-255 printable ASCII characters, without surrounding space');
  }
  const headers = new Headers(init.headers);
  const existing = headers.get(headerName);
  if (existing !== null && existing !== key) {
    throw new RangeError(`${headerName} is already set to a different value`);
  }
  headers.set(headerName, key);
  return headers;
}

class RetryableResponseError extends Error {
  readonly retryAfterMs: number | null;

  constructor(readonly response: Response, capMs: number) {
    super(`Retryable HTTP ${response.status}`);
    this.name = 'RetryableResponseError';
    this.retryAfterMs = parseRetryAfter(response.headers.get('retry-after'), capMs);
  }
}

/**
 * Fetch with retry + timeout in one.
 *
 * Retryable HTTP statuses are retried for idempotent methods by default;
 * POST/PATCH are only retried with retryUnsafeMethods. If every attempt gets a
 * retryable status, the last Response is returned rather than thrown.
 */
export async function qosFetch(
  url: string | URL,
  options: RequestInit & QoSFetchOptions = {}
): Promise<Response> {
  const {
    retries = 3,
    baseDelayMs = 1000,
    maxDelayMs = 30000,
    ms,
    timeout,
    retryStatuses = DEFAULT_RETRY_STATUSES,
    retryUnsafeMethods = false,
    idempotencyKey,
    idempotencyHeader = DEFAULT_IDEMPOTENCY_HEADER,
    maxRetryAfterMs = DEFAULT_MAX_RETRY_AFTER_MS,
    ...fetchInit
  } = options;

  if (Number.isNaN(maxRetryAfterMs) || maxRetryAfterMs < 0) {
    throw new RangeError('maxRetryAfterMs must be >= 0');
  }

  const timeoutMs = timeout ?? ms ?? 15000;
  const method = (fetchInit.method ?? 'GET').toUpperCase();
  const idempotentMethod = IDEMPOTENT_METHODS.has(method);
  if (retryUnsafeMethods && !idempotentMethod && !idempotencyKey) {
    throw new RangeError(
      `qosFetch: retryUnsafeMethods on ${method} needs an idempotencyKey, or the provider cannot tell a retry from a second request`,
    );
  }

  // Built once, outside the retry loop, so every attempt carries the same key.
  const requestInit: RequestInit = idempotencyKey
    ? { ...fetchInit, headers: idempotencyHeaders(fetchInit, idempotencyKey, idempotencyHeader) }
    : fetchInit;

  const canRetry = retryUnsafeMethods || idempotentMethod;

  const doFetch = () => fetchWithTimeout(url as string, { ...requestInit, timeoutMs });
  if (!canRetry) return doFetch();

  const fetchOnce = async () => {
    const response = await doFetch();
    if (retryStatuses.includes(response.status)) {
      throw new RetryableResponseError(response, maxRetryAfterMs);
    }
    return response;
  };

  try {
    return await withRetry(fetchOnce, {
      retries,
      baseDelayMs,
      maxDelayMs,
      retryableErrors: (error: unknown) => {
        if (error instanceof RetryableResponseError) return true;
        if (error instanceof Error) {
          return /network|timeout|abort|fetch failed/i.test(error.message);
        }
        return typeof error === 'object' && error !== null &&
          (error as { name?: string }).name === 'AbortError';
      },
      delayFor: (error, _attempt, computed) => {
        if (!(error instanceof RetryableResponseError)) return computed;
        // This hook runs only when another attempt is about to start, so the
        // final response keeps a readable body.
        void error.response.body?.cancel().catch(() => {});
        return error.retryAfterMs ?? computed;
      },
    });
  } catch (error) {
    if (error instanceof RetryableResponseError) return error.response;
    throw error;
  }
}
