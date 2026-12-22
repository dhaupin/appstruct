import { describe, expect, it } from 'vitest';
import { allowedFrom, assertTransition, canTransition, InvalidTransitionError, isTerminal } from './index';

describe('the payment state machine', () => {
  it('admits the happy path', () => {
    expect(canTransition('created', 'processing')).toBe(true);
    expect(canTransition('processing', 'succeeded')).toBe(true);
    expect(canTransition('succeeded', 'partially_refunded')).toBe(true);
    expect(canTransition('partially_refunded', 'refunded')).toBe(true);
  });

  it('lets a hosted checkout confirm from requires_payment, with no observed processing', () => {
    expect(canTransition('requires_payment', 'succeeded')).toBe(true);
    expect(canTransition('created', 'succeeded')).toBe(false);
  });

  it('refuses what cannot happen, and names the legal set', () => {
    expect(() => assertTransition('succeeded', 'processing')).toThrow(InvalidTransitionError);
    try {
      assertTransition('succeeded', 'processing');
    } catch (error) {
      expect((error as Error).message).toMatch(/cannot move from succeeded to processing/);
      expect((error as Error).message).toMatch(/partially_refunded, refunded/);
    }
  });

  it('treats failed, canceled and refunded as terminal', () => {
    for (const status of ['failed', 'canceled', 'refunded'] as const) {
      expect(isTerminal(status)).toBe(true);
      expect(allowedFrom(status)).toEqual([]);
    }
    expect(isTerminal('succeeded')).toBe(false);
  });

  it('refuses an unknown status instead of answering no', () => {
    expect(() => allowedFrom('refunded_two' as never)).toThrow(/unknown status/);
  });
});
