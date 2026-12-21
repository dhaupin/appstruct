import { describe, it, expect } from 'vitest';
import { createClock } from './clock.js';
import { CircuitBreaker } from './retry.js';
import { Throttler } from './throttler.js';

describe('createClock', () => {
  it('never goes backwards, and reports how far it was pushed', () => {
    let t = 100;
    const clock = createClock(() => t);

    expect(clock.now()).toBe(100);
    t = 50;
    expect(clock.now()).toBe(100);
    expect(clock.skew()).toBe(50);

    t = 120;
    expect(clock.now()).toBe(120);
    expect(clock.skew()).toBe(50);
  });

  it('counts a step back once, however many reads happen while behind', () => {
    let t = 100;
    const clock = createClock(() => t);
    clock.now();
    t = 90;
    expect(clock.now()).toBe(100);
    expect(clock.now()).toBe(100);
    expect(clock.now()).toBe(100);
    expect(clock.skew()).toBe(10);

    t = 80;
    clock.now();
    expect(clock.skew()).toBe(20);
  });

  it('refuses a source that is not a number', () => {
    const clock = createClock(() => Number.NaN);
    expect(() => clock.now()).toThrow(/finite number/);
  });

  it('advances monotonically by default', () => {
    const clock = createClock();
    const first = clock.now();
    const second = clock.now();
    expect(second).toBeGreaterThanOrEqual(first);
    expect(clock.skew()).toBe(0);
  });
});

describe('a circuit breaker under clock skew', () => {
  const failing = async () => {
    throw new Error('down');
  };

  it('is not held open by a backwards wall-clock step', async () => {
    let t = 10_000;
    const breaker = new CircuitBreaker({ failureThreshold: 1, resetTimeoutMs: 1_000, now: () => t });

    await expect(breaker.execute(failing)).rejects.toThrow('down');
    expect(breaker.status).toBe('open');
    expect(breaker.retryAfter).toBe(1_000);

    // NTP steps the wall clock back five seconds. With Date.now() the breaker
    // would now report six seconds to wait, and stay open for five extra.
    t = 5_000;
    expect(breaker.retryAfter).toBe(1_000);
    expect(breaker.canExecute).toBe(false);

    t = 11_001;
    expect(breaker.canExecute).toBe(true);
    expect(breaker.status).toBe('half-open');
    expect(breaker.clockSkew).toBe(5_000);
  });

  it('still opens and resets as usual on a steady clock', async () => {
    let t = 0;
    const breaker = new CircuitBreaker({ failureThreshold: 2, successThreshold: 1, resetTimeoutMs: 500, now: () => t });

    await expect(breaker.execute(failing)).rejects.toThrow('down');
    expect(breaker.status).toBe('closed');
    await expect(breaker.execute(failing)).rejects.toThrow('down');
    expect(breaker.status).toBe('open');

    t = 501;
    expect(await breaker.execute(async () => 'ok')).toBe('ok');
    expect(breaker.status).toBe('closed');
    expect(breaker.clockSkew).toBe(0);
  });
});

describe('a throttler under clock skew', () => {
  it('does not extend a window when the wall clock steps back', () => {
    let t = 10_000;
    const throttler = new Throttler({ limit: 1, window: 1_000, now: () => t });
    const call = throttler.throttle(() => 'ok');

    expect(call()).toBe('ok');
    expect(call()).toBeUndefined();

    // Five seconds backwards. A wall-clock window would block for five seconds.
    t = 5_000;
    expect(call()).toBeUndefined();

    // 1001 ms of real time after the call.
    t = 11_001;
    expect(call()).toBe('ok');
    expect(throttler.stats().skewMs).toBe(5_000);
  });
});
