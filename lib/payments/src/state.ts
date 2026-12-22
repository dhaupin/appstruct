/**
 * The payment state machine.
 *
 * A payment library's job is to make an illegal move impossible, not to hope the
 * caller does not make it. Every status has an explicit list of successors, and
 * anything else throws with both names and the legal set.
 */

export type PaymentStatus =
  | 'created'
  | 'requires_payment'
  | 'processing'
  | 'succeeded'
  | 'failed'
  | 'canceled'
  | 'partially_refunded'
  | 'refunded';

const TRANSITIONS: Readonly<Record<PaymentStatus, readonly PaymentStatus[]>> = Object.freeze({
  created: ['requires_payment', 'processing', 'canceled', 'failed'],
  // `succeeded` is reachable without an observed `processing` step: a hosted
  // checkout confirms on the provider's page and reports one outcome, so there
  // is no intermediate state for us to record.
  requires_payment: ['processing', 'succeeded', 'canceled', 'failed'],
  processing: ['succeeded', 'failed', 'canceled'],
  succeeded: ['partially_refunded', 'refunded'],
  partially_refunded: ['partially_refunded', 'refunded'],
  // Terminal: a failed payment is not retried in place. Take a new one, so the
  // attempt that failed stays legible in the ledger.
  failed: [],
  canceled: [],
  refunded: [],
});

export const TERMINAL: readonly PaymentStatus[] = Object.freeze(['failed', 'canceled', 'refunded']);

export class InvalidTransitionError extends Error {
  readonly code = 'INVALID_TRANSITION';
  constructor(readonly from: PaymentStatus, readonly to: PaymentStatus) {
    super(`payment: cannot move from ${from} to ${to} (allowed: ${allowedFrom(from).join(', ') || 'none'})`);
    this.name = 'InvalidTransitionError';
  }
}

export function allowedFrom(status: PaymentStatus): readonly PaymentStatus[] {
  const allowed = TRANSITIONS[status];
  if (!allowed) throw new Error(`payment: unknown status ${String(status)}`);
  return allowed;
}

export function canTransition(from: PaymentStatus, to: PaymentStatus): boolean {
  return allowedFrom(from).includes(to);
}

export function assertTransition(from: PaymentStatus, to: PaymentStatus): void {
  if (!canTransition(from, to)) throw new InvalidTransitionError(from, to);
}

export function isTerminal(status: PaymentStatus): boolean {
  return TERMINAL.includes(status);
}
