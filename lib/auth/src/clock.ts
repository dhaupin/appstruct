/**
 * Time, split in two - and the guard for the one question that needs it.
 *
 * The wall clock is for **display** and for **comparing across machines**: it is
 * the number a person reads and the number another host agrees with. It is also
 * the number NTP steps, a container resync rewinds, and a resume from suspend
 * moves by hours. Any duration measured against it inherits the jump:
 *
 *   - a session whose `expiresAt` is an hour in the future becomes valid for
 *     another hour when the clock steps back, because the comparison never
 *     reaches it;
 *   - a lockout armed for five minutes stays armed for an hour;
 *   - a forwards step does the opposite and ends both early.
 *
 * So every deadline in this package is a duration on a monotonic source, and
 * `qos` owns that source: `createClock` clamps a source that goes backwards, so
 * a deadline can stall but never un-expire. `auth` does not re-implement the
 * clamp, and it does not import the whole of `qos` to get it - the subpath is
 * `@creadev.org/qos/clock`.
 *
 * ## The one wall comparison, and its guard
 *
 * A stored session is different. `expiresAt` in a serialized record is a wall
 * stamp, and `restoreSessions` has to ask how much of it is left - the exact
 * comparison a step corrupts. That is what `createClockGuard` answers: it
 * samples wall and monotonic time together, and while they disagree by more than
 * a budget it refuses with `ClockUntrustedError` instead of guessing. Trust
 * returns after the clock has been calm for `settleMs`.
 *
 * In-memory deadlines do not go through the guard. They are measured, not
 * guessed, so refusing them would reject answers that are still exactly right.
 */

import {
  createClock,
  createClockGuard,
  ClockUntrustedError,
  type ClockGuard,
  type ClockGuardOptions,
} from '@creadev.org/qos/clock';

export interface AuthClock {
  /** Wall-clock milliseconds. For `expiresAt`, display and cross-machine comparison. */
  wall(): number;
  /** Monotonic milliseconds. For every deadline this package compares. */
  monotonic(): number;
  /** False when the runtime had no monotonic source and deadlines use the wall clock. */
  readonly monotonicSource: boolean;
}

/** The runtime cannot measure a duration, so a deadline would be a wall-clock guess. */
export class MonotonicClockUnavailableError extends Error {
  readonly code = 'MONOTONIC_CLOCK_UNAVAILABLE';
  constructor() {
    super(
      'auth: this runtime has no monotonic clock, so session expiry and lockout would follow the wall clock and a backwards step would extend both',
    );
    this.name = 'MonotonicClockUnavailableError';
  }
}

export interface AuthClockOptions {
  /** Wall clock, injectable for tests. Defaults to `Date.now`. */
  wall?: () => number;
  /**
   * Monotonic source, injectable for tests. `undefined` detects
   * `performance.now`; `null` says the runtime has none and accepts the wall
   * fallback.
   */
  mono?: (() => number) | null;
}

function detectMono(): (() => number) | null {
  const perf = (globalThis as { performance?: { now?: () => number } }).performance;
  if (perf && typeof perf.now === 'function') {
    const now = perf.now.bind(perf);
    return () => now();
  }
  return null;
}

export function createAuthClock(options: AuthClockOptions = {}): AuthClock {
  const wall = options.wall ?? Date.now;
  const mono = options.mono === undefined ? detectMono() : options.mono;
  const clock = createClock(mono ?? wall);

  return {
    wall,
    monotonic: () => clock.now(),
    monotonicSource: mono !== null,
  };
}

const systemClock = createAuthClock();

/** The process clock: `Date.now` for the wall, `performance.now` for durations. */
export function systemAuthClock(): AuthClock {
  return systemClock;
}

/** Refuse a runtime that cannot measure a duration, instead of degrading quietly. */
export function requireMonotonicClock(clock: AuthClock = systemClock): AuthClock {
  if (!clock.monotonicSource) throw new MonotonicClockUnavailableError();
  return clock;
}

/** The guard for wall stamps, so a caller can share the one `auth` uses. */
export function createAuthGuard(options?: ClockGuardOptions): ClockGuard {
  return createClockGuard(options);
}

export { ClockUntrustedError };
export type { ClockGuard, ClockGuardOptions, ClockGuardStats } from '@creadev.org/qos/clock';
