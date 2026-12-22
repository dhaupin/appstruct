import { describe, expect, it } from 'vitest';
import { ClockUntrustedError, createClockGuard } from './clock-guard.js';

/** Two clocks a test can step independently. */
function clocks(wallStart = 1_000_000, monoStart = 50_000) {
  const state = { wall: wallStart, mono: monoStart };
  return {
    state,
    wall: () => state.wall,
    mono: () => state.mono,
    /** Ordinary time passing: both move together. */
    pass(ms: number) {
      state.wall += ms;
      state.mono += ms;
    },
    /** A wall-clock step: only the wall moves. */
    step(ms: number) {
      state.wall += ms;
    },
  };
}

describe('createClockGuard', () => {
  it('stays trusted while ordinary time passes', () => {
    const clock = clocks();
    const guard = createClockGuard({ wall: clock.wall, mono: clock.mono, budgetMs: 1_000 });

    guard.sample();
    clock.pass(5_000);

    expect(guard.trusted()).toBe(true);
    expect(guard.stats().steps).toBe(0);
  });

  it('refuses a freshness answer after a forwards step', () => {
    const clock = clocks();
    const guard = createClockGuard({ wall: clock.wall, mono: clock.mono, budgetMs: 1_000 });

    guard.sample();
    clock.step(3_600_000);

    expect(guard.trusted()).toBe(false);
    const error = (() => {
      try {
        guard.assertTrusted('a freshness check');
      } catch (caught) {
        return caught;
      }
    })();
    expect(error).toBeInstanceOf(ClockUntrustedError);
    expect((error as ClockUntrustedError).code).toBe('CLOCK_UNTRUSTED');
    expect((error as ClockUntrustedError).direction).toBe('forward');
    expect((error as ClockUntrustedError).jumpMs).toBe(3_600_000);
  });

  it('refuses after a backwards step too, because that is the replay direction', () => {
    const clock = clocks();
    const guard = createClockGuard({ wall: clock.wall, mono: clock.mono, budgetMs: 1_000 });

    guard.sample();
    clock.step(-3_600_000);

    expect(guard.trusted()).toBe(false);
    expect(guard.stats().lastDirection).toBe('backward');
    expect(() => guard.assertTrusted('a replay-window check')).toThrow(/moved -3600000 ms backward/);
  });

  it('ignores a step inside the budget, and reports it', () => {
    const clock = clocks();
    const guard = createClockGuard({ wall: clock.wall, mono: clock.mono, budgetMs: 1_000 });

    guard.sample();
    clock.step(300);

    const sample = guard.sample();
    expect(sample.trusted).toBe(true);
    expect(sample.jumpMs).toBe(300);
    expect(sample.direction).toBeNull();
  });

  it('returns to trusted after the settle window, measured on the monotonic clock', () => {
    const clock = clocks();
    const guard = createClockGuard({ wall: clock.wall, mono: clock.mono, budgetMs: 1_000, settleMs: 60_000 });

    guard.sample();
    clock.step(3_600_000);
    expect(guard.trusted()).toBe(false);

    // Still inside the settle window, and the wall clock is untouched.
    clock.pass(59_999);
    expect(guard.trusted()).toBe(false);

    clock.pass(1);
    expect(guard.trusted()).toBe(true);
    expect(guard.stats().steps).toBe(1);
  });

  it('a second step restarts the settle window', () => {
    const clock = clocks();
    const guard = createClockGuard({ wall: clock.wall, mono: clock.mono, budgetMs: 1_000, settleMs: 60_000 });

    guard.sample();
    clock.step(5_000);
    guard.sample();
    clock.pass(30_000);
    guard.sample();
    // A second step 30 s into the first one's settle window restarts it, so the
    // clock is still untrusted 59 s after the second step even though it would
    // have settled by now had the first been the only one.
    clock.step(5_000);
    guard.sample();
    clock.pass(59_000);

    expect(guard.trusted()).toBe(false);
    clock.pass(1_000);
    expect(guard.trusted()).toBe(true);
    expect(guard.stats().steps).toBe(2);
  });

  it('samples on the decision, so a caller that never sampled cannot answer through a step', () => {
    const clock = clocks();
    const guard = createClockGuard({ wall: clock.wall, mono: clock.mono, budgetMs: 1_000 });

    // No explicit sample() anywhere: the step happens before the first decision.
    clock.pass(1_000);
    expect(guard.withinWindow(clock.state.wall, 60_000)).toBe(true);

    clock.step(120_000);
    expect(() => guard.withinWindow(clock.state.wall, 60_000)).toThrow(ClockUntrustedError);
  });

  it('answers a window it can trust', () => {
    const clock = clocks();
    const guard = createClockGuard({ wall: clock.wall, mono: clock.mono });

    const seenAt = clock.state.wall;
    clock.pass(1_000);
    expect(guard.withinWindow(seenAt, 5_000)).toBe(true);

    clock.pass(10_000);
    expect(guard.withinWindow(seenAt, 5_000)).toBe(false);
  });

  it('refuses a stamp from the future rather than reading it as fresh', () => {
    const clock = clocks();
    const guard = createClockGuard({ wall: clock.wall, mono: clock.mono, budgetMs: 1_000 });

    // A stamp 5 s ahead: either this clock stepped back or the stamp is not a
    // local reading. `now - at` is negative, which a naive age check calls fresh.
    const ahead = clock.state.wall + 5_000;
    expect(() => guard.withinWindow(ahead, 60_000)).toThrow(/stamp in the future/);
  });

  it('answers hold liveness while trusted and refuses while not', () => {
    const clock = clocks();
    const guard = createClockGuard({ wall: clock.wall, mono: clock.mono, budgetMs: 1_000 });

    const timeout = clock.state.wall + 30_000;
    expect(guard.isBefore(timeout)).toBe(true);

    clock.pass(31_000);
    expect(guard.isBefore(timeout)).toBe(false);

    clock.step(3_600_000);
    expect(() => guard.isBefore(timeout)).toThrow(ClockUntrustedError);
  });

  it('refuses a source that is not a finite number', () => {
    const guard = createClockGuard({ wall: () => Number.NaN, mono: () => 1 });
    expect(() => guard.sample()).toThrow(/finite number/);
  });

  it('rejects a negative budget or settle window', () => {
    expect(() => createClockGuard({ budgetMs: -1 })).toThrow(/budgetMs/);
    expect(() => createClockGuard({ settleMs: -1 })).toThrow(/settleMs/);
  });

  it('reports its state without letting a caller move it', () => {
    const clock = clocks();
    const guard = createClockGuard({ wall: clock.wall, mono: clock.mono, budgetMs: 1_000, settleMs: 60_000 });
    guard.sample();
    clock.step(5_000);
    guard.sample();

    const stats = guard.stats();
    expect(stats).toMatchObject({ budgetMs: 1_000, settleMs: 60_000, trusted: false, steps: 1, lastJumpMs: 5_000 });
    expect(Object.isFrozen(stats)).toBe(true);
  });
});
