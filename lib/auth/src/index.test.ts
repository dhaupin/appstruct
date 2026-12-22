import { describe, it, expect } from 'vitest';
import { Auth, createAuth, validateToken } from '../src/index';
import {
  ClockUntrustedError,
  MonotonicClockUnavailableError,
  createAuthClock,
  requireMonotonicClock,
  systemAuthClock,
  type AuthClock,
} from '../src/clock';
import { createClockGuard } from '@creadev.org/qos/clock';

/**
 * A clock whose wall and monotonic halves move independently, so a test can step
 * one without the other - which is what a real NTP step does.
 */
function fakeClock(startWall = 1_000_000) {
  let wall = startWall;
  let mono = 0;
  const clock: AuthClock = {
    wall: () => wall,
    monotonic: () => mono,
    monotonicSource: true,
  };
  return {
    clock,
    /** Ordinary time passing: both halves move. */
    advance(ms: number) {
      wall += ms;
      mono += ms;
    },
    /** A wall-clock step, with no time passing. */
    stepWall(ms: number) {
      wall += ms;
    },
  };
}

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
    const time = fakeClock();
    const auth = new Auth({ maxAttempts: 2, lockoutDuration: 60_000, clock: time.clock });
    auth.recordFailure('user');
    auth.recordFailure('user');
    expect(auth.isLockedOut('user')).toBe(true);

    time.advance(59_999);
    expect(auth.isLockedOut('user')).toBe(true);

    time.advance(2);
    expect(auth.isLockedOut('user')).toBe(false);
    // The count reset with the window, so one more failure is not a lockout.
    auth.recordFailure('user');
    expect(auth.isLockedOut('user')).toBe(false);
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

describe('a wall clock that steps', () => {
  it('does not revive an expired session when the wall clock steps back', () => {
    const time = fakeClock();
    const auth = new Auth({ clock: time.clock });
    const id = auth.createSession('tok_step', 1_000);

    time.advance(500);
    expect(auth.validateSession(id)).toBe(true);

    // The session's period passes while the wall clock is rewound an hour.
    time.stepWall(-3_600_000);
    time.advance(600);

    expect(auth.validateSession(id)).toBe(false);
    expect(auth.getSession(id)).toBeUndefined();
  });

  it('keeps a lockout alive for its own window, not for the rewind', () => {
    const time = fakeClock();
    const auth = new Auth({ maxAttempts: 1, lockoutDuration: 60_000, clock: time.clock });
    auth.recordFailure('user');
    expect(auth.isLockedOut('user')).toBe(true);

    time.stepWall(-3_600_000);
    time.advance(60_001);

    expect(auth.isLockedOut('user')).toBe(false);
  });

  it('expires normally when the wall clock jumps forward', () => {
    const time = fakeClock();
    const auth = new Auth({ clock: time.clock });
    const id = auth.createSession('tok_forward', 60_000);

    // A forward step is not time passing: the session has not aged.
    time.stepWall(3_600_000);
    expect(auth.validateSession(id)).toBe(true);

    time.advance(60_001);
    expect(auth.validateSession(id)).toBe(false);
  });

  it('sweeps on the monotonic deadline, not on the wall stamp', () => {
    const time = fakeClock();
    const auth = new Auth({ clock: time.clock });
    const id = auth.createSession('tok_clean', 1_000);

    time.stepWall(-3_600_000);
    expect(auth.clean()).toBe(0);

    time.advance(1_001);
    expect(auth.clean()).toBe(1);
    expect(auth.getSession(id)).toBeUndefined();
  });

  it('keeps the wall stamp on the session, for display', () => {
    const time = fakeClock(1_000_000);
    const auth = new Auth({ clock: time.clock });
    const id = auth.createSession('tok_display', 5_000);

    const session = auth.getSession(id)!;
    expect(session.createdAt).toBe(1_000_000);
    expect(session.expiresAt).toBe(1_005_000);
  });
});

describe('the clock itself', () => {
  it('uses a monotonic source in this runtime', () => {
    expect(systemAuthClock().monotonicSource).toBe(true);
    expect(typeof systemAuthClock().monotonic()).toBe('number');
  });

  it('says so when the runtime has none, and refuses when asked to require one', () => {
    const clock = createAuthClock({ wall: () => 1_000, mono: null });

    expect(clock.monotonicSource).toBe(false);
    expect(clock.monotonic()).toBe(1_000);
    expect(() => requireMonotonicClock(clock)).toThrow(MonotonicClockUnavailableError);
  });

  it('refuses at construction when the caller requires a monotonic clock', () => {
    const clock = createAuthClock({ mono: null });
    expect(() => new Auth({ clock, requireMonotonic: true })).toThrow(MonotonicClockUnavailableError);
  });

  it('names the refusal with a code a caller can branch on', () => {
    const clock = createAuthClock({ mono: null });
    let thrown: unknown = null;
    try {
      new Auth({ clock, requireMonotonic: true });
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(MonotonicClockUnavailableError);
    expect((thrown as MonotonicClockUnavailableError).code).toBe('MONOTONIC_CLOCK_UNAVAILABLE');
  });
});

describe('sessions that cross a process boundary', () => {
  it('restores a session and keeps what was left of it', () => {
    const time = fakeClock();
    const before = new Auth({ clock: time.clock });
    const id = before.createSession('tok_restored', 60_000, { user: 'u1' });

    const records = before.exportSessions();
    const after = new Auth({ clock: time.clock });
    const result = after.restoreSessions(records);

    expect(result).toEqual({ restored: 1, expired: 0, implausible: 0 });
    expect(after.validateToken('tok_restored')).toBe(id);
    expect(after.getSession(id)?.data).toEqual({ user: 'u1' });

    time.advance(59_999);
    expect(after.validateSession(id)).toBe(true);
    time.advance(2);
    expect(after.validateSession(id)).toBe(false);
  });

  it('drops a record that is already expired instead of restoring it', () => {
    const time = fakeClock();
    const before = new Auth({ clock: time.clock });
    before.createSession('tok_stale', 1_000);
    const records = before.exportSessions();

    time.advance(2_000);
    const after = new Auth({ clock: time.clock });

    expect(after.restoreSessions(records)).toEqual({ restored: 0, expired: 1, implausible: 0 });
    expect(after.validateToken('tok_stale')).toBeUndefined();
  });

  it('refuses a record that claims more time than a session can have', () => {
    const time = fakeClock();
    const before = new Auth({ clock: time.clock });
    before.createSession('tok_long', 86_400_000);
    const records = before.exportSessions();

    const after = new Auth({ clock: time.clock });
    expect(after.restoreSessions(records, { maxLifetimeMs: 3_600_000 })).toEqual({
      restored: 0,
      expired: 0,
      implausible: 1,
    });
  });

  it('refuses to restore through a wall-clock step, and names the refusal', () => {
    const time = fakeClock();
    const guard = createClockGuard({ wall: time.clock.wall, mono: time.clock.monotonic });
    const before = new Auth({ clock: time.clock, guard });
    before.createSession('tok_stepped', 60_000);
    const records = before.exportSessions();

    // Establish the guard's baseline, then step the wall clock back an hour
    // without any time passing.
    expect(guard.trusted()).toBe(true);
    time.stepWall(-3_600_000);

    const after = new Auth({ clock: time.clock, guard });
    expect(() => after.restoreSessions(records)).toThrow(ClockUntrustedError);
    expect(after.listSessions()).toEqual([]);
  });

  it('exports wall stamps only, never the local deadline', () => {
    const time = fakeClock(1_000_000);
    const auth = new Auth({ clock: time.clock });
    auth.createSession('tok_shape', 5_000);

    const [record] = auth.exportSessions();
    expect(Object.keys(record).sort()).toEqual(['createdAt', 'data', 'expiresAt', 'id', 'token']);
    expect(record.expiresAt).toBe(1_005_000);
  });

  it('refuses a record whose expiresAt is not a finite number', () => {
    const auth = new Auth();
    const record = { id: 'x', token: 't', createdAt: 0, expiresAt: Number.NaN, data: {} };

    expect(() => auth.restoreSessions([record])).toThrow(TypeError);
  });
});
