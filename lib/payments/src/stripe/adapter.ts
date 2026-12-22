/**
 * Stripe objects in this package's vocabulary. Translation only: nothing here
 * dials, reads a clock, or keeps state, so every mapping is a pure function a
 * test can call with a fixture.
 *
 * The one rule that matters: an event carries `paymentId`. Stripe has no
 * lookup by session, so the id travels out on the session
 * (`client_reference_id`, and `metadata.payment_id` for the objects hanging off
 * it) and comes back on the event. An event that lost it is refused rather than
 * guessed at.
 */

import { money } from '../money.js';
import type { CheckoutSession, PaymentEvent, PortalSession } from '../gateway.js';

export interface StripeCheckoutSession {
  id?: unknown;
  url?: unknown;
  expires_at?: unknown;
  client_reference_id?: unknown;
  amount_total?: unknown;
  currency?: unknown;
}

export interface StripePortalSession {
  url?: unknown;
}

export interface StripeEvent {
  id?: unknown;
  type?: unknown;
  created?: unknown;
  data?: { object?: unknown };
}

export class StripeShapeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StripeShapeError';
  }
}

function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value === '') {
    throw new StripeShapeError(`stripe: ${field} is missing`);
  }
  return value;
}

function metadataOf(object: unknown): Record<string, string> {
  if (!object || typeof object !== 'object') return {};
  const metadata = (object as { metadata?: unknown }).metadata;
  if (!metadata || typeof metadata !== 'object') return {};
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(metadata as Record<string, unknown>)) {
    if (typeof value === 'string') out[key] = value;
  }
  return out;
}

export function checkoutSessionToSession(session: StripeCheckoutSession): CheckoutSession {
  const providerRef = requireString(session.id, 'session id');
  // A session with no url cannot be paid, and returning one would send the
  // payer to `null`.
  const url = requireString(session.url, 'session url');
  return {
    providerRef,
    url,
    ...(typeof session.expires_at === 'number' ? { expiresAt: session.expires_at * 1000 } : {}),
  };
}

export function portalSessionToSession(session: StripePortalSession): PortalSession {
  return { url: requireString(session.url, 'portal url') };
}

function amountOf(object: unknown, field: string): { amount: number; currency: string } | null {
  if (!object || typeof object !== 'object') return null;
  const record = object as Record<string, unknown>;
  const amount = record[field];
  const currency = record.currency;
  if (typeof amount !== 'number' || typeof currency !== 'string') return null;
  return { amount, currency: currency.toUpperCase() };
}

/**
 * One Stripe event in, zero or more `PaymentEvent`s out.
 *
 * Anything not listed returns `[]`: an unrecognised type is not an error, it is
 * an event this package has no opinion about, and throwing would make a webhook
 * endpoint fail on a type Stripe adds tomorrow.
 *
 * A subscription renewal is not a payment in this ledger; that is product
 * policy and belongs to the host.
 */
export function stripeEventToPaymentEvents(event: StripeEvent): PaymentEvent[] {
  const type = typeof event.type === 'string' ? event.type : '';
  const object = event.data?.object;
  if (!object || typeof object !== 'object') return [];

  const metadata = metadataOf(object);
  const metadataPaymentId = metadata.payment_id || metadata.paymentId;
  const at = typeof event.created === 'number' ? event.created * 1000 : undefined;
  const id = typeof event.id === 'string' ? event.id : undefined;

  const build = (
    eventType: PaymentEvent['type'],
    paymentId: string,
    providerRef: string,
    extra: { amount?: { amount: number; currency: string } | null; reason?: string } = {},
  ): PaymentEvent => ({
    type: eventType,
    paymentId,
    providerRef,
    ...(extra.amount ? { amount: money(extra.amount.amount, extra.amount.currency) } : {}),
    ...(extra.reason ? { reason: extra.reason } : {}),
    ...(id ? { id } : {}),
    ...(at ? { at } : {}),
    raw: event,
  });

  switch (type) {
    case 'checkout.session.completed': {
      const session = object as StripeCheckoutSession;
      const ref = requireString(session.id, 'session id');
      const paymentId =
        typeof session.client_reference_id === 'string' && session.client_reference_id !== ''
          ? session.client_reference_id
          : metadataPaymentId;
      if (!paymentId) {
        throw new StripeShapeError(
          'stripe: checkout.session.completed has no client_reference_id, so it cannot settle a payment',
        );
      }
      return [build('payment.succeeded', paymentId, ref, { amount: amountOf(session, 'amount_total') })];
    }

    case 'checkout.session.expired': {
      const session = object as StripeCheckoutSession;
      const ref = requireString(session.id, 'session id');
      const paymentId =
        typeof session.client_reference_id === 'string' && session.client_reference_id !== ''
          ? session.client_reference_id
          : metadataPaymentId;
      if (!paymentId) {
        throw new StripeShapeError(
          'stripe: checkout.session.expired has no client_reference_id, so it cannot cancel a payment',
        );
      }
      return [build('payment.canceled', paymentId, ref, { reason: 'session expired' })];
    }

    case 'payment_intent.payment_failed': {
      const ref = requireString((object as { id?: unknown }).id, 'payment intent id');
      if (!metadataPaymentId) {
        throw new StripeShapeError(
          'stripe: payment_intent.payment_failed has no metadata.payment_id, so it cannot fail a payment',
        );
      }
      const failure = (object as { last_payment_error?: { message?: unknown } }).last_payment_error;
      const reason = failure && typeof failure.message === 'string' ? failure.message : undefined;
      return [build('payment.failed', metadataPaymentId, ref, { reason })];
    }

    case 'charge.refunded': {
      const ref = requireString((object as { id?: unknown }).id, 'charge id');
      if (!metadataPaymentId) {
        throw new StripeShapeError(
          'stripe: charge.refunded has no metadata.payment_id, so it cannot refund a payment',
        );
      }
      // `amount_refunded` is cumulative, and the ledger records the payment's
      // refunded total, so the cumulative figure is the one it wants.
      return [build('payment.refunded', metadataPaymentId, ref, { amount: amountOf(object, 'amount_refunded') })];
    }

    default:
      return [];
  }
}
