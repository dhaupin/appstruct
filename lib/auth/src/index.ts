/**
 * @creadev.org/auth
 *
 * Auth - token validation, session management.
 */

import { randomBytes, timingSafeEqual } from 'node:crypto';
import {
  createAuthClock,
  createAuthGuard,
  requireMonotonicClock,
  type AuthClock,
  type ClockGuard,
} from './clock.js';

export {
  ClockUntrustedError,
  MonotonicClockUnavailableError,
  createAuthClock,
  createAuthGuard,
  requireMonotonicClock,
  systemAuthClock,
} from './clock.js';
export type { AuthClock, AuthClockOptions } from './clock.js';
export type { ClockGuard, ClockGuardOptions, ClockGuardStats } from './clock.js';

// ============================================================================
// TYPES
// ============================================================================

export interface AuthOptions {
  /** Max failed attempts before lockout */
  maxAttempts?: number;
  /** Lockout duration in ms */
  lockoutDuration?: number;
  /** Injected clock, so a test can step the wall clock without stepping time. */
  clock?: AuthClock;
  /** Injected clock guard, for the wall stamps in restored sessions. */
  guard?: ClockGuard;
  /** Throw `MonotonicClockUnavailableError` instead of falling back to the wall clock. */
  requireMonotonic?: boolean;
}

/**
 * A session as it crosses a process boundary: wall stamps only. The monotonic
 * deadline is local to the process that armed it, so a restore recomputes one
 * from what is left of `expiresAt`.
 */
export interface SerializedSession {
  id: string;
  token: string;
  createdAt: number;
  expiresAt: number;
  data: Record<string, unknown>;
}

export interface RestoreResult {
  restored: number;
  /** Already past its `expiresAt`. */
  expired: number;
  /** Claims more time left than `maxLifetimeMs` allows. */
  implausible: number;
}

export interface AuthSession {
  id: string;
  token: string;
  /** Wall-clock milliseconds. For display and for another host to compare. */
  createdAt: number;
  /**
   * Wall-clock milliseconds. Display only: liveness is decided on the monotonic
   * deadline, so a backwards wall-clock step cannot revive this session.
   */
  expiresAt: number;
  data: Record<string, unknown>;
}

// ============================================================================
// AUTH
// ============================================================================

// A token is a bearer credential: `===` compares until the first difference and
// leaks how much of the prefix matched, one request at a time. Compare the whole
// value instead. The length is still observable; that is the usual trade.
function tokensEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, 'utf8');
  const right = Buffer.from(b, 'utf8');
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export class Auth {
  private sessions = new Map<string, AuthSession>();
  private failedAttempts = new Map<string, number>();
  /** Monotonic deadlines, keyed by session id. Never a wall stamp. */
  private deadlines = new Map<string, number>();
  /** Monotonic lockout deadlines. Never a wall stamp. */
  private lockedUntil = new Map<string, number>();
  private maxAttempts: number;
  private lockoutDuration: number;
  /** Wall for display, monotonic for deadlines. See `./clock.ts`. */
  readonly clock: AuthClock;
  /** Refuses a wall-stamp comparison while the clock has stepped. */
  readonly guard: ClockGuard;

  constructor(options: AuthOptions = {}) {
    this.maxAttempts = options.maxAttempts ?? 5;
    this.lockoutDuration = options.lockoutDuration ?? 300000; // 5 min
    const clock = options.clock ?? createAuthClock();
    this.clock = options.requireMonotonic ? requireMonotonicClock(clock) : clock;
    this.guard = options.guard ?? createAuthGuard();
  }

  /** Create session */
  createSession(token: string, expiresIn: number = 86400000, data?: Record<string, unknown>): string {
    const id = this.generateId();
    const wall = this.clock.wall();
    const session: AuthSession = {
      id,
      token,
      createdAt: wall,
      expiresAt: wall + expiresIn,
      data: data ?? {},
    };

    this.sessions.set(id, session);
    // The deadline is a duration, so it is measured on the monotonic clock. A
    // backwards wall step then changes what the screen shows, not who is in.
    this.deadlines.set(id, this.clock.monotonic() + expiresIn);
    return id;
  }

  /** Validate session */
  validateSession(id: string): boolean {
    const session = this.sessions.get(id);
    if (!session) return false;
    const deadline = this.deadlines.get(id);
    if (deadline === undefined || this.clock.monotonic() > deadline) {
      this.sessions.delete(id);
      this.deadlines.delete(id);
      return false;
    }
    return true;
  }

  /** Get session */
  getSession(id: string): AuthSession | undefined {
    return this.sessions.get(id);
  }

  /** Delete session */
  deleteSession(id: string): boolean {
    this.deadlines.delete(id);
    return this.sessions.delete(id);
  }

  /** Validate token */
  validateToken(token: string): string | undefined {
    for (const [id, session] of this.sessions) {
      if (tokensEqual(session.token, token) && this.validateSession(id)) {
        return id;
      }
    }
    return undefined;
  }

  /** Record failed attempt */
  recordFailure(id: string): void {
    const attempts = (this.failedAttempts.get(id) ?? 0) + 1;
    this.failedAttempts.set(id, attempts);
    // A lockout that never expires is a permanent denial of service for the
    // account it protects, so the failure that reaches the ceiling arms it.
    if (attempts >= this.maxAttempts) {
      this.lockedUntil.set(id, this.clock.monotonic() + this.lockoutDuration);
    }
  }

  /** Check locked out */
  isLockedOut(id: string): boolean {
    const until = this.lockedUntil.get(id);
    if (until === undefined) return false;
    if (this.clock.monotonic() < until) return true;
    // The window has passed: the caller gets a fresh set of attempts rather
    // than one, so a stale count cannot re-lock them on the next typo.
    this.failedAttempts.delete(id);
    this.lockedUntil.delete(id);
    return false;
  }

  /** Clear failure */
  clearFailure(id: string): void {
    this.failedAttempts.delete(id);
    this.lockedUntil.delete(id);
  }

  /** List sessions */
  listSessions(): AuthSession[] {
    return Array.from(this.sessions.values());
  }

  /** Clean expired sessions */
  clean(): number {
    const now = this.clock.monotonic();
    let cleaned = 0;

    for (const [id] of this.sessions) {
      const deadline = this.deadlines.get(id);
      if (deadline === undefined || now > deadline) {
        this.sessions.delete(id);
        this.deadlines.delete(id);
        cleaned++;
      }
    }

    return cleaned;
  }

  /**
   * Sessions as data, for a process that is about to end.
   *
   * The records carry the bearer tokens: this is a credential store's dump, and
   * it has to be handled like one.
   */
  exportSessions(): SerializedSession[] {
    return Array.from(this.sessions.values(), (session) => ({
      id: session.id,
      token: session.token,
      createdAt: session.createdAt,
      expiresAt: session.expiresAt,
      data: { ...session.data },
    }));
  }

  /**
   * Adopt sessions from another process, or from this one before it restarted.
   *
   * `expiresAt` is a wall stamp, so this is the one place where a clock step
   * corrupts the answer: it would extend a session or void it. The guard refuses
   * while the clock is untrusted, which is a `ClockUntrustedError` rather than a
   * silent zero.
   */
  restoreSessions(
    records: readonly SerializedSession[],
    options: { maxLifetimeMs?: number } = {},
  ): RestoreResult {
    this.guard.assertTrusted('restoring sessions');
    const result: RestoreResult = { restored: 0, expired: 0, implausible: 0 };
    const wall = this.clock.wall();
    const monotonic = this.clock.monotonic();

    for (const record of records) {
      if (!Number.isFinite(record.expiresAt)) {
        throw new TypeError('auth: a serialized session needs a finite expiresAt');
      }
      const remaining = record.expiresAt - wall;
      if (remaining <= 0) {
        result.expired++;
        continue;
      }
      if (options.maxLifetimeMs !== undefined && remaining > options.maxLifetimeMs) {
        // A record that claims more time than a session can have was written by a
        // clock that has since moved, or not written by this package.
        result.implausible++;
        continue;
      }
      this.sessions.set(record.id, {
        id: record.id,
        token: record.token,
        createdAt: record.createdAt,
        expiresAt: record.expiresAt,
        data: { ...record.data },
      });
      this.deadlines.set(record.id, monotonic + remaining);
      result.restored++;
    }

    return result;
  }

  private generateId(): string {
    // A session id is a bearer credential too: Math.random() is not a CSPRNG,
    // and 26 base36 characters of it are guessable.
    return randomBytes(24).toString('base64url');
  }
}

// ============================================================================
// FACTORY
// ============================================================================

export function createAuth(options?: AuthOptions): Auth {
  return new Auth(options);
}

// ============================================================================
// DEFAULT AUTH
// ============================================================================

const defaultAuth = new Auth();

/** Create default session */
export function createSession(token: string, expiresIn?: number, data?: Record<string, unknown>): string {
  return defaultAuth.createSession(token, expiresIn, data);
}

/** Validate session */
export function validateSession(id: string): boolean {
  return defaultAuth.validateSession(id);
}

/** Validate token */
export function validateToken(token: string): string | undefined {
  return defaultAuth.validateToken(token);
}