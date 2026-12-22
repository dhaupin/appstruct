/**
 * Time, split in two.
 *
 * The wall clock is for **display** and for **comparing across machines**: it is
 * the number a person reads and the number another host agrees with. It is also
 * the number NTP steps, a container resync rewinds, and a resume from suspend
 * moves by hours. Any duration measured against it inherits the jump:
 *
 *   - a session whose `expiresAt` is an hour in the future becomes valid for
 *     another hour when the clock steps back, because the comparison never
 *     reaches it;
 *   - a lockout armed for five minutes stays armed for an hour, because
 *     `now < lockedUntil` stays true;
 *   - a forwards step does the opposite and ends both early.
 *
 * A monotonic source advances at one rate and never jumps, so every deadline in
 * this package is measured on it. The wall clock is still recorded on the
 * session, because `expiresAt` is what an admin screen shows and what a second
 * host would compare against.
 *
 * ## The refusal, and why it is this one
 *
 * `qos 0.6.0` ships `createClockGuard`, which refuses freshness answers while
 * the wall clock is untrusted. `auth` does not adopt it, and the reason is
 * narrow: nothing here compares a wall stamp that came from outside the process.
 * Sessions and lockouts are created and checked in one process, so a monotonic
 * deadline is not a guess to be refused - it is the answer. Adopting the guard
 * would add a dependency edge from a security package to a reliability package
 * with no call site to justify it. If `auth` ever grows a session it can restore
 * from a stored wall stamp, that is the trigger to adopt the guard, and the
 * refusal will be `ClockUntrustedError` at that call.
 *
 * The one degraded case is named instead of hidden: a runtime with no monotonic
 * source falls back to the wall clock, and `monotonicSource` says so. A caller
 * that cannot accept the fallback asks for `requireMonotonic`, and gets
 * `MonotonicClockUnavailableError` rather than a quiet weakening.
 */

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

  return {
    wall,
    monotonic: mono ?? wall,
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
