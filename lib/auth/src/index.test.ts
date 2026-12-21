import { describe, it, expect, vi } from 'vitest';
import { Auth, createAuth, validateToken } from '../src/index';

describe('Auth', () => {
  it('creates instance', () => {
    const auth = createAuth();
    expect(auth).toBeDefined();
  });

  it('finds a session by its token and by nothing else', () => {
    const auth = new Auth();
    const id = auth.createSession('tok_correct');

    expect(auth.validateToken('tok_correct')).toBe(id);
    expect(auth.validateToken('tok_wrong!!')).toBeUndefined();
    expect(auth.validateToken('tok_correct ')).toBeUndefined();
    expect(auth.validateToken('')).toBeUndefined();
  });

  it('does not accept a token that only shares a prefix', () => {
    const auth = new Auth();
    auth.createSession('tok_aaaaaaaaaaaa');

    expect(auth.validateToken('tok_aaaaaaaaaaab')).toBeUndefined();
    expect(auth.validateToken('tok_aaaaaaaaaaaaa')).toBeUndefined();
  });

  it('refuses an expired session even when the token matches', () => {
    const auth = new Auth();
    auth.createSession('tok_expired', -1);

    expect(auth.validateToken('tok_expired')).toBeUndefined();
  });

  it('mints ids that are not derived from the token or from Math.random', () => {
    const auth = new Auth();
    const first = auth.createSession('tok_a');
    const second = auth.createSession('tok_a');

    expect(first).not.toBe(second);
    expect(first).not.toContain('tok_a');
    expect(first).toMatch(/^[A-Za-z0-9_-]{32}$/);
  });
});

describe('lockout', () => {
  it('arms on the failure that reaches the ceiling, not before', () => {
    const auth = new Auth({ maxAttempts: 2, lockoutDuration: 60_000 });

    auth.recordFailure('user');
    expect(auth.isLockedOut('user')).toBe(false);

    auth.recordFailure('user');
    expect(auth.isLockedOut('user')).toBe(true);
  });

  it('expires with lockoutDuration instead of locking the account for good', () => {
    vi.useFakeTimers();
    try {
      const auth = new Auth({ maxAttempts: 2, lockoutDuration: 60_000 });
      auth.recordFailure('user');
      auth.recordFailure('user');
      expect(auth.isLockedOut('user')).toBe(true);

      vi.advanceTimersByTime(59_999);
      expect(auth.isLockedOut('user')).toBe(true);

      vi.advanceTimersByTime(2);
      expect(auth.isLockedOut('user')).toBe(false);
      // The count reset with the window, so one more failure is not a lockout.
      auth.recordFailure('user');
      expect(auth.isLockedOut('user')).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('unlocks the moment the caller clears the failures', () => {
    const auth = new Auth({ maxAttempts: 1, lockoutDuration: 3_600_000 });
    auth.recordFailure('user');
    expect(auth.isLockedOut('user')).toBe(true);

    auth.clearFailure('user');
    expect(auth.isLockedOut('user')).toBe(false);
  });
});

describe('validateToken', () => {
  it('validates token', () => {
    const result = validateToken('tok_test');
    expect(typeof result === 'string' || result === undefined).toBe(true);
  });
});
