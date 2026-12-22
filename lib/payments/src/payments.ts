/**
 * The payments facade: the state machine applied to a store.
 *
 * Two ways in: `charge()` when the host calls the provider and gets an answer,
 * and `checkout()` + `applyEvent()` when the provider calls the host back. Both
 * end in the same state machine and the same ledger.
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
import { DuplicateIdempotencyKeyError, PaymentNotFoundError, type LedgerEntry, type Payment, type PaymentStore } from './store.js';
import type { CheckoutSession, PaymentEvent, PaymentGateway } from './gateway.js';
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

/**
 * How a provider settles refunds.
 *
 * `api` calls `refund`. `manual` says the host settles outside the API - a
 * dashboard, a bank transfer - and the ledger records that it happened there.
 * `none` refuses. It is inferred from `refund` when omitted, and inferred as
 * `none` when there is no `refund` at all: silence is not a refund.
 */
export type RefundMode = 'api' | 'manual' | 'none';

/** The provider port. Nothing here is bundled: a host writes its own. */
export interface Provider {
  charge(request: ChargeRequest): Promise<ChargeResult>;
  refund?(request: { payment: Payment; amount: Money; idempotencyKey: string }): Promise<void>;
  refunds?: RefundMode;
}

export interface PaymentsOptions {
  store: PaymentStore;
  provider?: Provider;
  /** Optional: a hosted checkout, a portal, and webhook verification. */
  gateway?: PaymentGateway;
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

export interface CheckoutInput {
  successUrl?: string;
  cancelUrl?: string;
  metadata?: Record<string, string>;
}

export interface CheckoutResult {
  payment: Payment;
  url: string;
  providerRef: string;
}

export interface Payments {
  /** Idempotent by key: the second call returns the first payment, not a second one. */
  create(input: CreateInput): Promise<Payment>;
  charge(paymentId: string, input?: { idempotencyKey?: string }): Promise<Payment>;
  refund(paymentId: string, input: { amount?: Money; idempotencyKey: string }): Promise<Payment>;
  cancel(paymentId: string): Promise<Payment>;
  /** Opens a hosted checkout for a payment and records the session on it. */
  checkout(paymentId: string, input?: CheckoutInput): Promise<CheckoutResult>;
  /**
   * Settles a payment from a normalized provider event. A repeat of an event
   * that already landed returns the payment unchanged.
   */
  applyEvent(event: PaymentEvent): Promise<Payment>;
  get(paymentId: string): Promise<Payment>;
  ledger(paymentId: string): Promise<unknown[]>;
}

const REFUND_TYPES = ['partially_refunded', 'refunded'] as const;

function isRefundEntry(entry: LedgerEntry): boolean {
  return REFUND_TYPES.some((type) => entry.type === `payment.${type}`);
}

function refundKeyOf(entry: LedgerEntry): string | undefined {
  const data = entry.data as { refundKey?: unknown } | null;
  return data && typeof data.refundKey === 'string' ? data.refundKey : undefined;
}

function refundModeOf(provider: Provider | undefined): RefundMode {
  if (!provider) return 'none';
  if (provider.refunds) return provider.refunds;
  return typeof provider.refund === 'function' ? 'api' : 'none';
}


function defaultNewId(): string {
  const webcrypto = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (webcrypto && typeof webcrypto.randomUUID === 'function') return `pay_${webcrypto.randomUUID()}`;
  throw new PaymentError('no crypto.randomUUID available; pass newId');
}

export function createPayments(options: PaymentsOptions): Payments {
  const { store, provider, gateway } = options;
  const now = options.now ?? Date.now;
  const newId = options.newId ?? defaultNewId;

  if (!store) throw new PaymentError('a store is required');
  if (provider?.refunds === 'api' && typeof provider.refund !== 'function') {
    throw new PaymentError('refunds: "api" needs a refund() implementation');
  }

  const requirePayment = async (paymentId: string): Promise<Payment> => {
    const payment = await store.get(paymentId);
    if (!payment) throw new PaymentNotFoundError(paymentId);
    return payment;
  };

  const write = async (payment: Payment, next: Partial<Payment>, type: string, data: unknown): Promise<Payment> => {
    const stored = await store.update({ ...payment, ...next, updatedAt: now() }, payment.version);
    // No transaction in the port: if this append fails, the payment row is ahead
    // of its ledger and the event is recoverable from the row, not the reverse.
    await store.append({ paymentId: stored.id, at: now(), type, data });
    return stored;
  };

  const move = async (
    payment: Payment,
    to: PaymentStatus,
    type: string,
    data: unknown = {},
    patch: Partial<Payment> = {},
  ): Promise<Payment> => {
    assertTransition(payment.status, to);
    return write(payment, { ...patch, status: to }, type, data);
  };

  const refundEntries = async (paymentId: string): Promise<LedgerEntry[]> =>
    (await store.ledger(paymentId)).filter(isRefundEntry);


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
      if (!input || typeof input.idempotencyKey !== 'string' || input.idempotencyKey.length === 0) {
        throw new PaymentError('a refund idempotency key is required');
      }

      // The key is recorded on the ledger entry, so a retry replays the result
      // instead of adding the amount to `refunded` a second time.
      const seen = (await refundEntries(payment.id)).some((entry) => refundKeyOf(entry) === input.idempotencyKey);
      if (seen) return payment;

      const remaining = subtract(payment.amount, payment.refunded);
      const amount = input.amount ?? remaining;
      if (amount.currency !== payment.amount.currency) {
        throw new MoneyError(`cannot refund ${amount.currency} on a ${payment.amount.currency} payment`);
      }
      if (amount.amount > remaining.amount) {
        throw new PaymentError(`refund of ${amount.amount} ${amount.currency} exceeds the ${remaining.amount} left`);
      }
      if (amount.amount === 0) throw new PaymentError('a refund must be greater than zero');

      const mode = refundModeOf(provider);
      if (mode === 'none') {
        throw new PaymentError(
          'this provider cannot refund: implement Provider.refund, or set refunds: "manual" if the host settles refunds outside the API',
        );
      }

      if (mode === 'api') {
        // External side effect first: if it fails, nothing local has changed.
        // The key goes to the provider too, because a retry after a crash
        // between here and the row update must not refund twice.
        await provider!.refund!({ payment, amount, idempotencyKey: input.idempotencyKey });
      }

      const refunded = add(payment.refunded, amount);
      const to: PaymentStatus = equals(refunded, payment.amount) ? 'refunded' : 'partially_refunded';
      const data = { amount, refunded, refundKey: input.idempotencyKey, ...(mode === 'manual' ? { manual: true } : {}) };
      return move(payment, to, `payment.${to}`, data, { refunded });
    },

    async checkout(paymentId, input): Promise<CheckoutResult> {
      if (typeof gateway?.createCheckout !== 'function') {
        throw new PaymentError('checkout requires a gateway that implements createCheckout');
      }
      const payment = await requirePayment(paymentId);
      const opened =
        payment.status === 'requires_payment'
          ? payment
          : await move(payment, 'requires_payment', 'payment.checkout_opened');

      const session: CheckoutSession = await gateway.createCheckout({
        payment: opened,
        successUrl: input?.successUrl,
        cancelUrl: input?.cancelUrl,
        metadata: input?.metadata,
      });
      if (
        !session ||
        typeof session.url !== 'string' ||
        session.url.length === 0 ||
        typeof session.providerRef !== 'string' ||
        session.providerRef.length === 0
      ) {
        throw new PaymentError('the gateway returned no url and providerRef');
      }

      const stored = await write(opened, { providerRef: session.providerRef }, 'payment.checkout_created', {
        providerRef: session.providerRef,
        url: session.url,
      });
      return { payment: stored, url: session.url, providerRef: session.providerRef };
    },

    async applyEvent(event): Promise<Payment> {
      if (!event || typeof event.paymentId !== 'string' || event.paymentId.length === 0) {
        throw new PaymentError('an event must carry the paymentId it round-tripped through the provider');
      }
      if (typeof event.providerRef !== 'string' || event.providerRef.length === 0) {
        throw new PaymentError('an event must carry the providerRef it is about');
      }

      const payment = await requirePayment(event.paymentId);
      if (payment.providerRef && payment.providerRef !== event.providerRef) {
        throw new PaymentError(
          `event for ${event.providerRef} does not belong to ${payment.id}, which is ${payment.providerRef}`,
        );
      }
      const data = { providerRef: event.providerRef, reason: event.reason, eventId: event.id };

      switch (event.type) {
        case 'payment.processing':
          if (payment.status === 'processing') return payment;
          return move(payment, 'processing', 'payment.processing', data, { providerRef: event.providerRef });

        case 'payment.succeeded':
          if (payment.status === 'succeeded') return payment;
          return move(payment, 'succeeded', 'payment.succeeded', data, { providerRef: event.providerRef });

        case 'payment.failed':
          if (payment.status === 'failed') return payment;
          return move(payment, 'failed', 'payment.failed', data, { providerRef: event.providerRef });

        case 'payment.canceled':
          if (payment.status === 'canceled') return payment;
          return move(payment, 'canceled', 'payment.canceled', data, { providerRef: event.providerRef });

        case 'payment.refunded': {
          if (payment.status === 'refunded') return payment;
          const remaining = subtract(payment.amount, payment.refunded);
          const amount = event.amount ?? remaining;
          if (amount.currency !== payment.amount.currency) {
            throw new MoneyError(`cannot refund ${amount.currency} on a ${payment.amount.currency} payment`);
          }
          if (amount.amount > remaining.amount) {
            throw new PaymentError(`refund of ${amount.amount} ${amount.currency} exceeds the ${remaining.amount} left`);
          }
          if (amount.amount === 0) throw new PaymentError('a refund must be greater than zero');

          const refunded = add(payment.refunded, amount);
          const to: PaymentStatus = equals(refunded, payment.amount) ? 'refunded' : 'partially_refunded';
          return move(payment, to, `payment.${to}`, { ...data, amount, refunded, provider: true }, { refunded });
        }

        default:
          throw new PaymentError(`unknown event type ${String((event as { type?: unknown }).type)}`);
      }
    },

    async cancel(paymentId): Promise<Payment> {
      const payment = await requirePayment(paymentId);
      return move(payment, 'canceled', 'payment.canceled');
    },

    get: requirePayment,

    ledger: async (paymentId) => store.ledger(paymentId),
  };
}
