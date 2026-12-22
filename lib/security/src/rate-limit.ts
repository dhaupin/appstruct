/**
 * ============================================================================
 * Rate Limiting - a policy and a port
 * ============================================================================
 *
 * Two limiters, because they answer different questions.
 *
 * `RateLimiter` is a `Map` in this process. It is fine for one Node server and
 * it is not a security boundary anywhere else: Cloudflare isolates start empty,
 * a restart resets every budget, and two instances each allow the full limit.
 *
 * `createRateLimiter({ store })` is the same policy over a `RateLimitStore`, so
 * a D1, Redis or Durable Object implementation enforces one budget across every
 * instance. The policy does not move: the store counts, the limiter decides.
 *
 * USAGE:
 * ```typescript
 * import { RateLimiter } from '@creadev.org/security/rate-limit';
 *
 * const limiter = new RateLimiter({ maxRequests: 30, windowMs: 60000 });
 * const result = limiter.check('user-123', 'auth-status');
 * if (!result.allowed) console.log('Retry after', result.retryAfter);
 *
 * // Shared across instances:
 * const shared = createRateLimiter({ maxRequests: 30, windowMs: 60000, store: myStore() });
 * const verdict = await shared.check('user-123', 'auth-status');
 * ```
 *
 * ============================================================================
 */

export interface RateLimitOptions {
  /** Max requests per window */
  maxRequests: number;
  /** Window size in ms */
  windowMs: number;
  /** Cleanup interval (default: 60000) */
  cleanupIntervalMs?: number;
}

export interface CheckResult {
  allowed: boolean;
  remaining: number;
  retryAfter: number | null;
  resetAt: number;
}

/**
 * The counter port. `increment` has to be atomic across instances, which is the
 * whole point: two concurrent requests that both read `count = 0` and then write
 * `1` allow one request too many, and no amount of policy in the limiter fixes a
 * store that cannot count.
 *
 * Windows are aligned to `windowStart` rather than anchored at the first
 * request, so two instances agree on where a window begins without talking to
 * each other. The cost is the usual fixed-window burst across a boundary.
 */
export interface RateLimitStore {
  /** Count one request in the window starting at `windowStart`; return the new count. */
  increment(key: string, windowStart: number, windowMs: number): Promise<{ count: number; resetAt: number }>;
  /** Read the count without counting it. `null` when this window has no record. */
  read(key: string, windowStart: number): Promise<{ count: number; resetAt: number } | null>;
  /** Drop the key. */
  reset(key: string): Promise<void>;
}

export interface StoreRateLimiterOptions {
  maxRequests: number;
  windowMs: number;
  store: RateLimitStore;
  /** Injected clock, so a test can cross a window boundary. Defaults to `Date.now`. */
  now?: () => number;
}

export interface StoreRateLimiter {
  check(key: string, endpointId?: string): Promise<CheckResult>;
  reset(key: string, endpointId?: string): Promise<void>;
  remaining(key: string, endpointId?: string): Promise<number>;
}

function assertOptions(options: { maxRequests: number; windowMs: number }): void {
  if (!Number.isFinite(options.maxRequests) || options.maxRequests < 0) {
    throw new RangeError('maxRequests must be >= 0');
  }
  if (!Number.isFinite(options.windowMs) || options.windowMs <= 0) {
    throw new RangeError('windowMs must be > 0');
  }
}

/** In-memory rate limiter, per process. Not an abuse boundary behind more than one instance. */
export class RateLimiter {
  private limits = new Map<string, { count: number; resetAt: number }>();
  private options: RateLimitOptions;
  private cleanupTimer: ReturnType<typeof setInterval> | null = null;

  constructor(options: RateLimitOptions) {
    assertOptions(options);
    const cleanupIntervalMs = options.cleanupIntervalMs ?? 60000;
    if (!Number.isFinite(cleanupIntervalMs) || cleanupIntervalMs <= 0) {
      throw new RangeError('cleanupIntervalMs must be > 0');
    }
    this.options = { ...options, cleanupIntervalMs };
    this.startCleanup();
  }

  private startCleanup(): void {
    this.cleanupTimer = setInterval(() => {
      const now = Date.now();
      for (const [key, entry] of this.limits) {
        if (now > entry.resetAt) {
          this.limits.delete(key);
        }
      }
    }, this.options.cleanupIntervalMs ?? 60000);
    // Node timers keep the event loop alive; do not pin a CLI/server process.
    (this.cleanupTimer as unknown as { unref?: () => void }).unref?.();
  }

  /** Stop cleanup timer and clear all limits */
  destroy(): void {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
    this.limits.clear();
  }

  /** Reset limit for a key */
  check(key: string, endpointId?: string): CheckResult {
    const now = Date.now();
    const compositeKey = endpointId ? `${endpointId}:${key}` : key;
    const entry = this.limits.get(compositeKey);

    // No existing record - allow unless the limit is zero
    if (!entry) {
      const resetAt = now + this.options.windowMs;
      if (this.options.maxRequests <= 0) {
        this.limits.set(compositeKey, { count: 0, resetAt });
        return {
          allowed: false,
          remaining: 0,
          retryAfter: Math.ceil((resetAt - now) / 1000),
          resetAt,
        };
      }
      this.limits.set(compositeKey, { count: 1, resetAt });
      return {
        allowed: true,
        remaining: this.options.maxRequests - 1,
        retryAfter: null,
        resetAt,
      };
    }

    // Check if window expired
    if (now > entry.resetAt) {
      const resetAt = now + this.options.windowMs;
      this.limits.set(compositeKey, { count: 1, resetAt });
      return {
        allowed: true,
        remaining: this.options.maxRequests - 1,
        retryAfter: null,
        resetAt,
      };
    }

    // Within window - check limit
    if (entry.count >= this.options.maxRequests) {
      return {
        allowed: false,
        remaining: 0,
        retryAfter: Math.ceil((entry.resetAt - now) / 1000),
        resetAt: entry.resetAt,
      };
    }

    entry.count++;
    return {
      allowed: true,
      remaining: this.options.maxRequests - entry.count,
      retryAfter: null,
      resetAt: entry.resetAt,
    };
  }

  /** Reset limit for a key */
  reset(key: string, endpointId?: string): void {
    const compositeKey = endpointId ? `${endpointId}:${key}` : key;
    this.limits.delete(compositeKey);
  }

  /** Get remaining for a key */
  remaining(key: string, endpointId?: string): number {
    const compositeKey = endpointId ? `${endpointId}:${key}` : key;
    const entry = this.limits.get(compositeKey);
    if (!entry || Date.now() > entry.resetAt) {
      return this.options.maxRequests;
    }
    return Math.max(0, this.options.maxRequests - entry.count);
  }
}

/**
 * A limiter over a shared store. Same policy as `RateLimiter`, with the count
 * kept where every instance can see it.
 */
export function createRateLimiter(options: StoreRateLimiterOptions): StoreRateLimiter {
  assertOptions(options);
  if (!options.store) throw new RangeError('a store is required');
  const { maxRequests, windowMs, store } = options;
  const now = options.now ?? Date.now;
  const keyFor = (key: string, endpointId?: string): string => (endpointId ? `${endpointId}:${key}` : key);

  const windowAt = (at: number): { windowStart: number; resetAt: number } => {
    const windowStart = Math.floor(at / windowMs) * windowMs;
    return { windowStart, resetAt: windowStart + windowMs };
  };

  const verdict = (count: number, resetAt: number, at: number): CheckResult => {
    const allowed = count <= maxRequests;
    return {
      allowed,
      remaining: Math.max(0, maxRequests - count),
      retryAfter: allowed ? null : Math.max(1, Math.ceil((resetAt - at) / 1000)),
      resetAt,
    };
  };

  return {
    async check(key, endpointId): Promise<CheckResult> {
      const at = now();
      const { windowStart, resetAt } = windowAt(at);
      const counted = await store.increment(keyFor(key, endpointId), windowStart, windowMs);
      return verdict(counted.count, counted.resetAt ?? resetAt, at);
    },

    async reset(key, endpointId): Promise<void> {
      await store.reset(keyFor(key, endpointId));
    },

    async remaining(key, endpointId): Promise<number> {
      const at = now();
      const { windowStart } = windowAt(at);
      const counted = await store.read(keyFor(key, endpointId), windowStart);
      if (!counted) return maxRequests;
      return Math.max(0, maxRequests - counted.count);
    },
  };
}

/**
 * The reference store: a `Map`, atomic because JavaScript runs one task at a
 * time and `increment` does not await. It is the right store for one process and
 * for a test; it is not shared, so it is not a budget across instances.
 */
export function memoryRateLimitStore(): RateLimitStore {
  const counts = new Map<string, { windowStart: number; count: number; resetAt: number }>();

  return {
    async increment(key, windowStart, windowMs) {
      const existing = counts.get(key);
      const entry =
        existing && existing.windowStart === windowStart
          ? existing
          : { windowStart, count: 0, resetAt: windowStart + windowMs };
      entry.count += 1;
      counts.set(key, entry);
      return { count: entry.count, resetAt: entry.resetAt };
    },

    async read(key, windowStart) {
      const entry = counts.get(key);
      if (!entry || entry.windowStart !== windowStart) return null;
      return { count: entry.count, resetAt: entry.resetAt };
    },

    async reset(key) {
      counts.delete(key);
    },
  };
}

// ============================================================================
// UI Utilities (from weisync)
// ============================================================================

export type AnyFn = (...args: unknown[]) => void;

/**
 * Debounce - wait for calls to settle before executing.
 * Best for: search input, autosave, form validation.
 */
export function debounce<T extends AnyFn>(fn: T, waitMs = 0) {
  let t: ReturnType<typeof setTimeout> | undefined;

  const debounced = (...args: Parameters<T>) => {
    if (t) clearTimeout(t);
    t = setTimeout(() => fn(...args), waitMs);
  };

  debounced.cancel = () => {
    if (t) clearTimeout(t);
    t = undefined;
  };

  return debounced as T & { cancel: () => void };
}

/**
 * Throttle - rate-limit calls to a fixed interval.
 */
export function throttle<T extends AnyFn>(fn: T, waitMs = 0) {
  let t: ReturnType<typeof setTimeout> | undefined;
  let lastArgs: Parameters<T> | undefined;

  const throttled = (...args: Parameters<T>) => {
    if (!t) {
      fn(...args);
      t = setTimeout(() => {
        t = undefined;
        if (lastArgs) {
          const pending = lastArgs;
          lastArgs = undefined;
          fn(...pending);
        }
      }, waitMs);
    } else {
      lastArgs = args;
    }
  };

  throttled.cancel = () => {
    if (t) clearTimeout(t);
    t = undefined;
    lastArgs = undefined;
  };

  return throttled as T & { cancel: () => void };
}

/**
 * RAF throttle - rate-limit to animation frame.
 */
export function rafThrottle<T extends AnyFn>(fn: T) {
  let running = false;
  let queued = false;
  let lastArgs: Parameters<T> | undefined;

  const schedule = (cb: (time: number) => void) =>
    typeof requestAnimationFrame === 'function'
      ? requestAnimationFrame(cb)
      : setTimeout(() => cb(Date.now()), 16);

  const raf = () => {
    if (!queued) return;
    queued = false;
    running = true;
    fn(...lastArgs!);
    schedule(() => {
      running = false;
      if (queued) raf();
    });
  };

  const throttled = (...args: Parameters<T>) => {
    lastArgs = args;
    if (running) {
      queued = true;
    } else {
      queued = true;
      raf();
    }
  };

  throttled.cancel = () => {
    running = false;
    queued = false;
  };

  return throttled as T & { cancel: () => void };
}