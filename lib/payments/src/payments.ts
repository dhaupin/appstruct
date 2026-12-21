/**
 * The payments facade: the state machine applied to a store.
 *
 * It imports neither `db` nor a driver. A store is injected, a provider is
 * injected, and the clock is injected - which is what keeps this runnable in a
 * test, an edge runtime, or a process that only reconciles.
 *
 * The order of operations is deliberate: the local transition is recorded
 * before an external charge is attempted, so a crash between the two leaves a
 * payment in `processing` rather than one that was charged and never written
 * down. `processing` is recoverable (a provider lookup resolves it); a charge
 * with no record is not.
 */

import { add, equals, money, subtract, MoneyError } from './money.js';
import { assertTransition, InvalidTransitionError, type PaymentStatus } from './state.js';
import { DuplicateIdempotencyKeyError, PaymentNotFoundError, type Payment, type PaymentStore } from './store.js';
import type { Money } from './money.js';

export class PaymentError extends Error {
  readonly code = 'PAYMENT_INVALID';
  constructor(message: string) {
    super(`payment: ${message}`);
    this.name = 'PaymentError';
  }
}

export interface ChargeRequest {
  payment: Payment;
  idempotencyKey: string;
}

export interface ChargeResult {
  providerRef: string;
  status: 'succeeded' | 'failed';
  reason?: string;
}

/** The provider port. Nothing here is bundled: a host writes its own. */
export interface Provider {
  charge(request: ChargeRequest): Promise<ChargeResult>;
  refund?(request: { payment: Payment; amount: Money; idempotencyKey: string }): Promise<void>;
}

export interface PaymentsOptions {
  store: PaymentStore;
  provider?: Provider;
  /** Clock, injectable for tests. Defaults to `Date.now`. */
  now?: () => number;
  /** Id source, injectable for tests. Defaults to `crypto.randomUUID()`. */
  newId?: () => string;
}

export interface CreateInput {
  amount: Money;
  idempotencyKey: string;
  metadata?: Record<string, string>;
}

export interface Payments {
  /** Idempotent by key: the second call returns the first payment, not a second one. */
  create(input: CreateInput): Promise<Payment>;
  charge(paymentId: string, input?: { idempotencyKey?: string }): Promise<Payment>;
  refund(paymentId: string, input: { amount?: Money; idempotencyKey: string }): Promise<Payment>;
  cancel(paymentId: string): Promise<Payment>;
  get(paymentId: string): Promise<Payment>;
  ledger(paymentId: string): Promise<unknown[]>;
}

function defaultNewId(): string {
  const webcrypto = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (webcrypto && typeof webcrypto.randomUUID === 'function') return `pay_${webcrypto.randomUUID()}`;
  throw new PaymentError('no crypto.randomUUID available; pass newId');
}

export function createPayments(options: PaymentsOptions): Payments {
  const { store, provider } = options;
  const now = options.now ?? Date.now;
  const newId = options.newId ?? defaultNewId;

  if (!store) throw new PaymentError('a store is required');

  const requirePayment = async (paymentId: string): Promise<Payment> => {
    const payment = await store.get(paymentId);
    if (!payment) throw new PaymentNotFoundError(paymentId);
    return payment;
  };

  const move = async (
    payment: Payment,
    to: PaymentStatus,
    type: string,
    data: unknown = {},
    patch: Partial<Payment> = {},
  ): Promise<Payment> => {
    assertTransition(payment.status, to);
    const stored = await store.update({ ...payment, ...patch, status: to, updatedAt: now() }, payment.version);
    // No transaction in the port: if this append fails, the payment row is ahead
    // of its ledger and the event is recoverable from the row, not the reverse.
    await store.append({ paymentId: stored.id, at: now(), type, data });
    return stored;
  };

  return {
    async create(input: CreateInput): Promise<Payment> {
      if (!input || typeof input.idempotencyKey !== 'string' || input.idempotencyKey.length === 0) {
        throw new PaymentError('an idempotency key is required');
      }

      const existing = await store.findByIdempotencyKey(input.idempotencyKey);
      if (existing) return existing;

      const payment: Payment = {
        id: newId(),
        status: 'created',
        amount: input.amount,
        refunded: money(0, input.amount.currency),
        version: 1,
        createdAt: now(),
        updatedAt: now(),
        idempotencyKey: input.idempotencyKey,
        metadata: input.metadata,
      };

      try {
        await store.insert(payment);
      } catch (error) {
        // The key lost a race: the winner's payment is the answer, not an error.
        if (error instanceof DuplicateIdempotencyKeyError) {
          const winner = await store.findByIdempotencyKey(input.idempotencyKey);
          if (winner) return winner;
        }
        throw error;
      }

      await store.append({ paymentId: payment.id, at: now(), type: 'payment.created', data: { amount: payment.amount } });
      return payment;
    },

    async charge(paymentId, input): Promise<Payment> {
      if (!provider) throw new PaymentError('charge requires a provider');
      const payment = await requirePayment(paymentId);

      const processing = await move(payment, 'processing', 'payment.processing');
      const result = await provider.charge({
        payment: processing,
        idempotencyKey: input?.idempotencyKey ?? `${processing.id}:charge`,
      });

      const to: PaymentStatus = result.status === 'succeeded' ? 'succeeded' : 'failed';
      return move(processing, to, `payment.${to}`, { providerRef: result.providerRef, reason: result.reason }, {
        providerRef: result.providerRef,
      });
    },

    async refund(paymentId, input): Promise<Payment> {
      const payment = await requirePayment(paymentId);
      if (payment.status !== 'succeeded' && payment.status !== 'partially_refunded') {
        throw new InvalidTransitionError(payment.status, 'refunded');
      }

      const remaining = subtract(payment.amount, payment.refunded);
      const amount = input.amount ?? remaining;
      if (amount.currency !== payment.amount.currency) {
        throw new MoneyError(`cannot refund ${amount.currency} on a ${payment.amount.currency} payment`);
      }
      if (amount.amount > remaining.amount) {
        throw new PaymentError(`refund of ${amount.amount} ${amount.currency} exceeds the ${remaining.amount} left`);
      }
      if (amount.amount === 0) throw new PaymentError('a refund must be greater than zero');

      if (provider?.refund) {
        // External side effect first: if it fails, nothing local has changed.
        await provider.refund({ payment, amount, idempotencyKey: input.idempotencyKey });
      }

      const refunded = add(payment.refunded, amount);
      const to: PaymentStatus = equals(refunded, payment.amount) ? 'refunded' : 'partially_refunded';
      return move(payment, to, `payment.${to}`, { amount, refunded }, { refunded });
    },

    async cancel(paymentId): Promise<Payment> {
      const payment = await requirePayment(paymentId);
      return move(payment, 'canceled', 'payment.canceled');
    },

    get: requirePayment,

    ledger: async (paymentId) => store.ledger(paymentId),
  };
}
