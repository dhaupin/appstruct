/**
 * ============================================================================
 * Clock guard
 * ============================================================================
 *
 * PURPOSE:
 * The half of clock safety that `createClock` cannot provide: whether a
 * **freshness** answer may be given at all.
 *
 * WHY DURATIONS ARE NOT FRESHNESS:
 * `createClock` keeps every duration on a monotonic source and clamps a
 * backwards step, which is right for a breaker window, a rate limit or a retry
 * delay: those measure how long something took, and time standing still is a
 * safe answer. Freshness is the opposite question. "Is this nonce still inside
 * its TTL" and "is this hold still live" compare a wall stamp to the wall clock,
 * and a step in that clock does not make time pass - it makes the comparison
 * wrong:
 *
 *   - a backwards step re-admits a replay: the window looks fresh again;
 *   - a forwards step voids a live hold or session at once.
 *
 * Both answers are silent, and both are worse than a refusal. So this module
 * refuses while the clock is untrusted, with `CLOCK_UNTRUSTED`.
 *
 * HOW A STEP IS SEEN:
 * Wall and monotonic time are sampled together. Ordinary time passing moves
 * both by the same amount, so `wallDelta - monoDelta` is zero. A step leaves the
 * difference behind, and a difference beyond `budgetMs` is a step. Trust returns
 * after `settleMs` of monotonic time with no further step, measured on the
 * monotonic clock so the wait cannot itself be shortened by the clock being
 * wrong.
 *
 * A DECISION SAMPLES:
 * `trusted()` samples before it answers, and every helper here samples first, so
 * a caller that never sampled cannot read a freshness answer through a step.
 * ============================================================================
 */

export interface ClockGuardOptions {
  /** A wall-to-monotonic difference beyond this is a step (default 1000 ms). */
  budgetMs?: number;
  /** Monotonic ms of calm before trust returns (default 60000). */
  settleMs?: number;
  /** Wall clock, injectable for tests. Defaults to `Date.now`. */
  wall?: () => number;
  /** Monotonic clock, injectable for tests. Defaults to `performance.now`. */
  mono?: () => number;
}

export interface ClockSample {
  /** Signed difference: negative is a backwards step, positive forwards. */
  readonly jumpMs: number;
  readonly direction: 'backward' | 'forward' | null;
  readonly trusted: boolean;
  /** True on the sample that found the clock trusted again. */
  readonly settled: boolean;
}

export interface ClockGuardStats {
  readonly budgetMs: number;
  readonly settleMs: number;
  readonly trusted: boolean;
  readonly steps: number;
  readonly lastJumpMs: number;
  readonly lastDirection: 'backward' | 'forward' | null;
}

/** The wall clock moved further than the budget, so a freshness answer is refused. */
export class ClockUntrustedError extends Error {
  readonly code = 'CLOCK_UNTRUSTED';
  constructor(
    readonly decision: string,
    readonly jumpMs: number,
    readonly direction: 'backward' | 'forward' | null,
    readonly budgetMs: number,
  ) {
    super(
      `qos: refusing ${decision} - the wall clock moved ${jumpMs} ms ${direction ?? ''}, more than the ${budgetMs} ms budget`,
    );
    this.name = 'ClockUntrustedError';
  }
}

export interface ClockGuard {
  /** Compare the two clocks now. Call this on a timer to notice a step early. */
  sample(): ClockSample;
  /** Whether a freshness decision may be answered. Samples first. */
  trusted(): boolean;
  /** Refuse with `ClockUntrustedError` when the clock is untrusted. */
  assertTrusted(decision: string): void;
  /** Is `atWall` inside `maxAgeMs`? Refuses rather than guessing. */
  withinWindow(atWall: number, maxAgeMs: number): boolean;
  /** Is `timeoutWall` still ahead of the clock? Refuses rather than guessing. */
  isBefore(timeoutWall: number): boolean;
  stats(): ClockGuardStats;
}

function defaultMono(): () => number {
  const perf = (globalThis as { performance?: { now?: () => number } }).performance;
  if (perf && typeof perf.now === 'function') return () => perf.now!();
  return () => Date.now();
}

export function createClockGuard(options: ClockGuardOptions = {}): ClockGuard {
  const budgetMs = options.budgetMs ?? 1_000;
  const settleMs = options.settleMs ?? 60_000;
  const wall = options.wall ?? Date.now;
  const mono = options.mono ?? defaultMono();

  if (!Number.isFinite(budgetMs) || budgetMs < 0) throw new Error('qos: budgetMs must be >= 0');
  if (!Number.isFinite(settleMs) || settleMs < 0) throw new Error('qos: settleMs must be >= 0');

  let wallAt: number | null = null;
  let monoAt = 0;
  let untrustedAtMono: number | null = null;
  let steps = 0;
  let lastJumpMs = 0;
  let lastDirection: 'backward' | 'forward' | null = null;

  const isTrusted = (nowMono: number): boolean =>
    untrustedAtMono === null || nowMono - untrustedAtMono >= settleMs;

  const sample = (): ClockSample => {
    const nowWall = wall();
    const nowMono = mono();
    if (!Number.isFinite(nowWall) || !Number.isFinite(nowMono)) {
      throw new Error('qos: a clock guard source must return a finite number');
    }

    if (wallAt === null) {
      wallAt = nowWall;
      monoAt = nowMono;
      return { jumpMs: 0, direction: null, trusted: true, settled: false };
    }

    const skew = nowWall - wallAt - (nowMono - monoAt);
    wallAt = nowWall;
    monoAt = nowMono;

    if (Math.abs(skew) > budgetMs) {
      steps += 1;
      lastJumpMs = Math.round(skew);
      lastDirection = skew < 0 ? 'backward' : 'forward';
      untrustedAtMono = nowMono;
      return { jumpMs: lastJumpMs, direction: lastDirection, trusted: false, settled: false };
    }

    if (untrustedAtMono !== null && isTrusted(nowMono)) {
      untrustedAtMono = null;
      return { jumpMs: Math.round(skew), direction: null, trusted: true, settled: true };
    }

    return { jumpMs: Math.round(skew), direction: null, trusted: isTrusted(nowMono), settled: false };
  };

  const assertTrusted = (decision: string): void => {
    // Sampling here is the point: a decision cannot read a freshness answer
    // through a step that no timer happened to notice.
    sample();
    if (untrustedAtMono === null) return;
    throw new ClockUntrustedError(decision, lastJumpMs, lastDirection, budgetMs);
  };

  return {
    sample,
    trusted(): boolean {
      return sample().trusted;
    },
    assertTrusted,
    withinWindow(atWall: number, maxAgeMs: number): boolean {
      assertTrusted('a freshness check');
      if (!Number.isFinite(atWall)) throw new Error('qos: withinWindow needs the wall stamp it is checking');
      if (!Number.isFinite(maxAgeMs) || maxAgeMs < 0) {
        throw new Error('qos: withinWindow needs a non-negative window');
      }
      const age = wall() - atWall;
      // A stamp from the future is a clock event, not a fresh envelope: reading
      // the negative age as "inside the window" is how a backwards step admits
      // a replay.
      if (age < -budgetMs) throw new ClockUntrustedError('a stamp in the future', -age, 'backward', budgetMs);
      return age <= maxAgeMs;
    },
    isBefore(timeoutWall: number): boolean {
      assertTrusted('a liveness check');
      if (!Number.isFinite(timeoutWall)) throw new Error('qos: isBefore needs the wall timeout it is checking');
      return wall() < timeoutWall;
    },
    stats(): ClockGuardStats {
      return Object.freeze({
        budgetMs,
        settleMs,
        trusted: isTrusted(mono()),
        steps,
        lastJumpMs,
        lastDirection,
      });
    },
  };
}
