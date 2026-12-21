/**
 * @creadev.org/cache
 *
 * An LRU cache with a TTL and a byte budget.
 *
 * The entry ceiling was never the guard that mattered: a thousand values of one
 * megabyte each is a thousand-entry cache and a gigabyte of heap. `maxBytes` is
 * the budget, and a value that does not fit is refused rather than stored.
 */

// ============================================================================
// TYPES
// ============================================================================

export interface CacheOptions {
  /** Max entries (default: 1000) */
  maxSize?: number;
  /** Max total bytes held (default: 64 MiB) */
  maxBytes?: number;
  /** Default TTL in ms (default: 3600000 = 1hr) */
  ttl?: number;
  /**
   * How many bytes a value costs. Defaults to UTF-8 length for strings and the
   * JSON length for everything else. Pass one for values whose memory is not
   * proportional to their JSON.
   */
  measure?: (value: unknown) => number;
}

export interface CacheEntry<T> {
  value: T;
  expiry: number;
  accessCount: number;
  size: number;
}

export interface CacheStats {
  size: number;
  hits: number;
  misses: number;
  evictions: number;
  hitRate: number;
  /** Bytes currently held. */
  bytes: number;
  /** The budget those bytes are measured against. */
  maxBytes: number;
  /** Values refused because they were too large, negative, or unmeasurable. */
  rejected: number;
}

const DEFAULT_MAX_BYTES = 64 * 1024 * 1024;
const encoder = new TextEncoder();

/**
 * UTF-8 length for things with a length, JSON length for the rest. A value that
 * cannot be serialised cannot be measured, and an unmeasured value is not
 * stored - see `measure` in CacheOptions.
 */
export function estimateBytes(value: unknown): number {
  if (value === null || value === undefined) return 0;
  if (typeof value === 'string') return encoder.encode(value).length;
  if (typeof value === 'number') return 8;
  if (typeof value === 'boolean') return 4;
  if (typeof value === 'bigint') return 16;
  if (value instanceof ArrayBuffer) return value.byteLength;
  if (ArrayBuffer.isView(value)) return value.byteLength;
  const json = JSON.stringify(value);
  if (typeof json !== 'string') throw new Error('cache: value cannot be measured');
  return encoder.encode(json).length;
}

// ============================================================================
// CACHE
// ============================================================================

export class Cache<T = unknown> {
  /** Insertion order is recency order: a read moves the key to the end. */
  private cache = new Map<string, CacheEntry<T>>();
  private hits = 0;
  private misses = 0;
  private evictions = 0;
  private rejected = 0;
  private bytes = 0;
  private maxSize: number;
  private maxBytes: number;
  private defaultTTL: number;
  private measure: (value: unknown) => number;

  constructor(options: CacheOptions = {}) {
    const maxSize = options.maxSize ?? 1000;
    const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
    const ttl = options.ttl ?? 3600000;

    if (!Number.isInteger(maxSize) || maxSize < 1) throw new Error('cache: maxSize must be a positive integer');
    if (typeof maxBytes !== 'number' || Number.isNaN(maxBytes) || maxBytes < 1) {
      throw new Error('cache: maxBytes must be a positive number');
    }
    if (!Number.isFinite(ttl) || ttl < 0) throw new Error('cache: ttl must be a non-negative number');

    this.maxSize = maxSize;
    this.maxBytes = maxBytes;
    this.defaultTTL = ttl;
    this.measure = options.measure ?? estimateBytes;
  }

  /**
   * Store a value. Returns false when it was refused: too large for the budget,
   * unmeasurable, or measured as a non-finite/negative size.
   */
  set(key: string, value: T, options?: { ttl?: number }): boolean {
    let size: number;
    try {
      size = this.measure(value);
    } catch {
      this.rejected += 1;
      return false;
    }
    if (!Number.isFinite(size) || size < 0 || size > this.maxBytes) {
      this.rejected += 1;
      return false;
    }

    const previous = this.cache.get(key);
    if (previous) {
      this.bytes -= previous.size;
      this.cache.delete(key);
    }

    while (this.cache.size >= this.maxSize || this.bytes + size > this.maxBytes) {
      if (this.cache.size === 0) break;
      this.evict();
    }

    const ttl = options?.ttl ?? this.defaultTTL;
    this.cache.set(key, { value, expiry: Date.now() + ttl, accessCount: 0, size });
    this.bytes += size;
    return true;
  }

  /** Read a value and mark it most recently used. */
  get(key: string): T | undefined {
    const entry = this.cache.get(key);
    if (!entry) {
      this.misses += 1;
      return undefined;
    }
    if (Date.now() > entry.expiry) {
      this.remove(key);
      this.misses += 1;
      return undefined;
    }

    entry.accessCount += 1;
    this.hits += 1;
    this.cache.delete(key);
    this.cache.set(key, entry);
    return entry.value;
  }

  /** Presence, without counting as a hit or changing recency. */
  has(key: string): boolean {
    const entry = this.cache.get(key);
    if (!entry) return false;
    if (Date.now() > entry.expiry) {
      this.remove(key);
      return false;
    }
    return true;
  }

  delete(key: string): boolean {
    return this.remove(key);
  }

  clear(): void {
    this.cache.clear();
    this.hits = 0;
    this.misses = 0;
    this.evictions = 0;
    this.rejected = 0;
    this.bytes = 0;
  }

  /** Drop expired entries, returns how many. */
  clean(): number {
    const now = Date.now();
    let cleaned = 0;
    for (const [key, entry] of this.cache) {
      if (now > entry.expiry) {
        this.remove(key);
        cleaned += 1;
      }
    }
    return cleaned;
  }

  stats(): CacheStats {
    return {
      size: this.cache.size,
      hits: this.hits,
      misses: this.misses,
      evictions: this.evictions,
      hitRate: this.hits / (this.hits + this.misses) || 0,
      bytes: this.bytes,
      maxBytes: this.maxBytes,
      rejected: this.rejected,
    };
  }

  keys(): string[] {
    return Array.from(this.cache.keys());
  }

  /** Snapshot without counting hits or reordering. */
  values(): T[] {
    const now = Date.now();
    const values: T[] = [];
    for (const entry of this.cache.values()) {
      if (now > entry.expiry) continue;
      values.push(entry.value);
    }
    return values;
  }

  private remove(key: string): boolean {
    const entry = this.cache.get(key);
    if (!entry) return false;
    this.cache.delete(key);
    this.bytes -= entry.size;
    return true;
  }

  private evict(): void {
    const oldest = this.cache.keys().next();
    if (oldest.done) return;
    this.remove(oldest.value);
    this.evictions += 1;
  }
}

// ============================================================================
// FACTORY
// ============================================================================

export function createCache<T>(options?: CacheOptions): Cache<T> {
  return new Cache<T>(options);
}

export class LRU<T> extends Cache<T> {
  constructor(options?: CacheOptions) {
    super(options);
  }
}
