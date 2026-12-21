/**
 * @creadev.org/auth
 *
 * Auth - token validation, session management.
 */

import { randomBytes, timingSafeEqual } from 'node:crypto';

// ============================================================================
// TYPES
// ============================================================================

export interface AuthOptions {
  /** Max failed attempts before lockout */
  maxAttempts?: number;
  /** Lockout duration in ms */
  lockoutDuration?: number;
}

export interface AuthSession {
  id: string;
  token: string;
  createdAt: number;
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
  private lockedUntil = new Map<string, number>();
  private maxAttempts: number;
  private lockoutDuration: number;

  constructor(options: AuthOptions = {}) {
    this.maxAttempts = options.maxAttempts ?? 5;
    this.lockoutDuration = options.lockoutDuration ?? 300000; // 5 min
  }

  /** Create session */
  createSession(token: string, expiresIn: number = 86400000, data?: Record<string, unknown>): string {
    const id = this.generateId();
    const session: AuthSession = {
      id,
      token,
      createdAt: Date.now(),
      expiresAt: Date.now() + expiresIn,
      data: data ?? {},
    };

    this.sessions.set(id, session);
    return id;
  }

  /** Validate session */
  validateSession(id: string): boolean {
    const session = this.sessions.get(id);
    if (!session) return false;
    if (Date.now() > session.expiresAt) {
      this.sessions.delete(id);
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
      this.lockedUntil.set(id, Date.now() + this.lockoutDuration);
    }
  }

  /** Check locked out */
  isLockedOut(id: string): boolean {
    const until = this.lockedUntil.get(id);
    if (until === undefined) return false;
    if (Date.now() < until) return true;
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
    const now = Date.now();
    let cleaned = 0;

    for (const [id, session] of this.sessions) {
      if (now > session.expiresAt) {
        this.sessions.delete(id);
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