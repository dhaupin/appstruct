/**
 * @creadev.org/auth
 *
 * Auth - token validation, session management.
 */

import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createAuthClock, requireMonotonicClock, type AuthClock } from './clock.js';

export {
  MonotonicClockUnavailableError,
  createAuthClock,
  requireMonotonicClock,
  systemAuthClock,
} from './clock.js';
export type { AuthClock, AuthClockOptions } from './clock.js';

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
  /** Throw `MonotonicClockUnavailableError` instead of falling back to the wall clock. */
  requireMonotonic?: boolean;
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

  constructor(options: AuthOptions = {}) {
    this.maxAttempts = options.maxAttempts ?? 5;
    this.lockoutDuration = options.lockoutDuration ?? 300000; // 5 min
    const clock = options.clock ?? createAuthClock();
    this.clock = options.requireMonotonic ? requireMonotonicClock(clock) : clock;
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