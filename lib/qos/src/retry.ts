/**
 * ============================================================================
 * Retry Utilities
 * ============================================================================
 * 
 * PURPOSE:
 * Retry with exponential backoff for async operations.
 * 
 * USAGE:
 * ```typescript
 * import { withRetry, retryable, CircuitBreaker } from '@creadev.org/qos/retry';
 * 
 * // Retry with defaults
 * const result = await withRetry(() => fetchData(), { retries: 3 });
 * 
 * // Circuit breaker
 * const breaker = new CircuitBreaker({ failureThreshold: 5 });
 * await breaker.execute(() => riskyOperation());
 * ```
 * 
 * ============================================================================
 */

import { createClock, type Clock } from './clock.js';

export interface RetryOptions {
  /** Max retry attempts (default: 3) */
  retries?: number;
  /** Base delay in ms (default: 1000) */
  baseDelayMs?: number;
  /** Max delay cap in ms (default: 30000) */
  maxDelayMs?: number;
  /** Backoff multiplier (default: 2) */
  backoffMultiplier?: number;
  /** Add jitter 0-25% (default: true) */
  jitter?: boolean;
  /** Retry on specific errors */
  retryableErrors?: ((error: unknown) => boolean);
  /**
   * Replace the computed delay for a failure, e.g. with a server's
   * `Retry-After`. Called only when a retry is about to happen.
   */
  delayFor?: (error: unknown, attempt: number, computedMs: number) => number;
}

const DEFAULT_RETRIES = 3;
const DEFAULT_BASE_DELAY_MS = 1000;
const DEFAULT_MAX_DELAY_MS = 30000;
const DEFAULT_BACKOFF = 2;

/** Calculate delay with exponential backoff */
export function calculateDelay(
  attempt: number,
  baseDelay: number,
  maxDelay: number,
  multiplier: number,
  jitter: boolean
): number {
  const delay = baseDelay * Math.pow(multiplier, attempt);
  const jitted = jitter ? delay * Math.random() * 0.25 : 0;
  return Math.min(delay + jitted, maxDelay);
}

/** Check if error is retryable */
const defaultRetryable = (error: unknown): boolean => {
  if (error instanceof Error) {
    const message = error.message.toLowerCase();
    // Network, timeout, rate limit errors
    return message.includes('network') ||
           message.includes('timeout') ||
           message.includes('429') ||
           message.includes('rate limit') ||
           message.includes('econnrefused') ||
           message.includes('enoent');
  }
  return true;
};

/** Retry an async operation */
export async function withRetry<T>(
  operation: () => Promise<T>,
  options: RetryOptions = {}
): Promise<T> {
  const {
    retries = DEFAULT_RETRIES,
    baseDelayMs = DEFAULT_BASE_DELAY_MS,
    maxDelayMs = DEFAULT_MAX_DELAY_MS,
    backoffMultiplier = DEFAULT_BACKOFF,
    jitter = true,
    retryableErrors = defaultRetryable,
    delayFor,
  } = options;

  if (!Number.isInteger(retries) || retries < 0) {
    throw new RangeError('retries must be a non-negative integer');
  }
  if (!Number.isFinite(baseDelayMs) || baseDelayMs < 0) {
    throw new RangeError('baseDelayMs must be a finite number >= 0');
  }
  if (!Number.isFinite(maxDelayMs) || maxDelayMs < 0) {
    throw new RangeError('maxDelayMs must be a finite number >= 0');
  }
  if (!Number.isFinite(backoffMultiplier) || backoffMultiplier <= 0) {
    throw new RangeError('backoffMultiplier must be a finite number > 0');
  }

  let lastError: unknown;

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      
      // Check if should retry
      if (attempt < retries && retryableErrors(error)) {
        const computed = calculateDelay(
          attempt,
          baseDelayMs,
          maxDelayMs,
          backoffMultiplier,
          jitter
        );
        const delay = delayFor ? delayFor(error, attempt, computed) : computed;
        if (!Number.isFinite(delay) || delay < 0) {
          throw new RangeError('delayFor must return a finite number >= 0');
        }
        await new Promise(r => setTimeout(r, delay));
        continue;
      }
      
      throw error;
    }
  }

  throw lastError;
}

/** Mark function as retryable */
export function retryable<T extends (...args: unknown[]) => Promise<unknown>>(
  fn: T,
  options?: RetryOptions
): T {
  return ((...args: unknown[]) => withRetry(() => fn(...args), options)) as T;
}

// ============================================================================
// CIRCUIT BREAKER
// ============================================================================

export interface CircuitBreakerOptions {
  /** Failures before opening circuit (default: 5) */
  failureThreshold?: number;
  /** Successes before closing circuit (default: 3) */
  successThreshold?: number;
  /** Open duration in ms (default: 30000) */
  resetTimeoutMs?: number;
  /** Max concurrent half-open probes (default: 1) */
  halfOpenMaxCalls?: number;
  /** Clock source in ms (default: the monotonic clock; inject for tests) */
  now?: () => number;
}

const DEFAULT_FAILURE_THRESHOLD = 5;
const DEFAULT_SUCCESS_THRESHOLD = 3;
const DEFAULT_RESET_TIMEOUT_MS = 30000;
const DEFAULT_HALF_OPEN_MAX_CALLS = 1;

type CircuitState = 'closed' | 'open' | 'half-open';


/** Circuit breaker state */
export class CircuitBreaker {
  private state: CircuitState = 'closed';
  private failures = 0;
  private successes = 0;
  private nextAttempt: number = 0;
  private halfOpenCalls = 0;
  private options: Required<Omit<CircuitBreakerOptions, 'now'>>;
  private clock: Clock;

  constructor(options: CircuitBreakerOptions = {}) {
    this.clock = createClock(options.now);
    this.options = {
      failureThreshold: options.failureThreshold ?? DEFAULT_FAILURE_THRESHOLD,
      successThreshold: options.successThreshold ?? DEFAULT_SUCCESS_THRESHOLD,
      resetTimeoutMs: options.resetTimeoutMs ?? DEFAULT_RESET_TIMEOUT_MS,
      halfOpenMaxCalls: options.halfOpenMaxCalls ?? DEFAULT_HALF_OPEN_MAX_CALLS,
    };
    if (!Number.isInteger(this.options.halfOpenMaxCalls) || this.options.halfOpenMaxCalls < 1) {
      throw new RangeError('halfOpenMaxCalls must be a positive integer');
    }
  }

  /** Check if circuit allows execution */
  get canExecute(): boolean {
    if (this.state === 'closed') return true;
    // Half-open admits at most halfOpenMaxCalls probes at once.
    if (this.state === 'half-open') return this.halfOpenCalls < this.options.halfOpenMaxCalls;
    if (this.state === 'open' && this.clock.now() > this.nextAttempt) {
      this.state = 'half-open';
      this.successes = 0;
      return true;
    }
    return false;
  }

  /** Milliseconds of backwards clock movement that was ignored. */
  get clockSkew(): number {
    return this.clock.skew();
  }

  /** Get current state */
  get status(): CircuitState {
    return this.state;
  }

  /** Get time until next attempt */
  get retryAfter(): number {
    return Math.max(0, this.nextAttempt - this.clock.now());
  }

  /** Execute operation with circuit protection */
  async execute<T>(operation: () => Promise<T>): Promise<T> {
    if (!this.canExecute) {
      throw new Error(`Circuit open. Retry after ${this.retryAfter}ms`);
    }

    const probe = this.state === 'half-open';
    if (probe) this.halfOpenCalls++;

    try {
      const result = await operation();
      this.onSuccess();
      return result;
    } catch (error) {
      this.onFailure();
      throw error;
    } finally {
      if (probe) this.halfOpenCalls = Math.max(0, this.halfOpenCalls - 1);
    }
  }

  private onSuccess(): void {
    this.failures = 0;
    if (this.state === 'half-open') {
      this.successes++;
      if (this.successes >= this.options.successThreshold) {
        this.state = 'closed';
        this.halfOpenCalls = 0;
      }
    }
  }

  private onFailure(): void {
    this.failures++;
    if (this.state === 'half-open') {
      this.state = 'open';
      this.nextAttempt = this.clock.now() + this.options.resetTimeoutMs;
    } else if (this.failures >= this.options.failureThreshold) {
      this.state = 'open';
      this.nextAttempt = this.clock.now() + this.options.resetTimeoutMs;
    }
  }

  /** Reset circuit */
  reset(): void {
    this.state = 'closed';
    this.failures = 0;
    this.successes = 0;
    this.nextAttempt = 0;
    this.halfOpenCalls = 0;
  }
}