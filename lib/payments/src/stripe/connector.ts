/**
 * The Stripe connector: the only place in this package that dials.
 *
 * The transport is an argument. That is what makes the request shape assertable
 * without a network, and what lets a Worker, a Bun server and a Node process use
 * the same connector: each passes its own `fetch`.
 *
 * The connector holds no state between calls. The secret and the webhook secret
 * arrive at construction, are used per request, and are never written anywhere.
 */

import type {
  CheckoutRequest,
  CheckoutSession,
  PaymentEvent,
  PaymentGateway,
  PortalRequest,
  PortalSession,
} from '../gateway.js';
import {
  StripeShapeError,
  checkoutSessionToSession,
  portalSessionToSession,
  stripeEventToPaymentEvents,
  type StripeCheckoutSession,
  type StripeEvent,
  type StripePortalSession,
} from './adapter.js';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface StripeConnectorOptions {
  /** A restricted key is enough: checkout sessions and the portal only. */
  secretKey: string;
  /** The endpoint secret, needed only for `verifyWebhook`. */
  webhookSecret?: string;
  /** The transport. Required: this module never reaches for a global. */
  fetch: FetchLike;
  /** Defaults to `https://api.stripe.com`. */
  apiBase?: string;
  /** Reject a webhook older than this. Defaults to 300s, Stripe's own tolerance. */
  toleranceSeconds?: number;
  /** Clock, injectable so a signature test is not time-dependent. */
  now?: () => number;
}

const FORM = 'application/x-www-form-urlencoded';

function form(fields: Record<string, string | undefined>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined) params.set(key, value);
  }
  return params.toString();
}

function hex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Length-independent compare, so a wrong signature cannot be found one byte at a time. */
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function hmacSha256(secret: string, payload: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
  ]);
  return hex(await crypto.subtle.sign('HMAC', key, encoder.encode(payload)));
}

function parseSignatureHeader(header: string): { timestamp: number; signatures: string[] } {
  let timestamp = Number.NaN;
  const signatures: string[] = [];
  for (const part of header.split(',')) {
    const [key, value] = part.split('=', 2).map((piece) => piece.trim());
    if (key === 't') timestamp = Number(value);
    else if (key === 'v1' && value) signatures.push(value);
  }
  if (!Number.isFinite(timestamp) || signatures.length === 0) {
    throw new StripeShapeError('stripe: the Stripe-Signature header is not a t/v1 pair');
  }
  return { timestamp, signatures };
}

export class StripeError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: unknown,
  ) {
    super(message);
    this.name = 'StripeError';
  }
}

export function createStripeConnector(options: StripeConnectorOptions): PaymentGateway {
  const { secretKey, webhookSecret, fetch } = options;
  if (!secretKey) throw new StripeShapeError('stripe: a secretKey is required');
  if (typeof fetch !== 'function') throw new StripeShapeError('stripe: a fetch transport is required');
  const apiBase = (options.apiBase ?? 'https://api.stripe.com').replace(/\/+$/, '');
  const tolerance = (options.toleranceSeconds ?? 300) * 1000;
  const now = options.now ?? Date.now;

  const post = async <T>(
    path: string,
    body: string,
    idempotencyKey: string | undefined,
  ): Promise<T> => {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${secretKey}`,
      'Content-Type': FORM,
    };
    // Stripe collapses a retry onto the first request when the key matches, so
    // the key is derived from the payment rather than generated per attempt.
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;

    const response = await fetch(`${apiBase}${path}`, { method: 'POST', headers, body });
    const text = await response.text();
    let parsed: unknown = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = text;
    }
    if (!response.ok) {
      const message =
        parsed && typeof parsed === 'object' && 'error' in parsed
          ? String((parsed as { error: { message?: unknown } }).error?.message ?? response.statusText)
          : response.statusText || `HTTP ${response.status}`;
      throw new StripeError(`stripe: ${message}`, response.status, parsed);
    }
    return parsed as T;
  };

  return {
    id: 'stripe',
    capabilities: ['checkout', 'portal', 'webhook'],

    async createCheckout(request: CheckoutRequest): Promise<CheckoutSession> {
      const { payment } = request;
      const body = form({
        mode: 'payment',
        success_url: request.successUrl,
        cancel_url: request.cancelUrl,
        client_reference_id: payment.id,
        'line_items[0][quantity]': '1',
        'line_items[0][price_data][currency]': payment.amount.currency.toLowerCase(),
        'line_items[0][price_data][unit_amount]': String(payment.amount.amount),
        'line_items[0][price_data][product_data][name]': request.metadata?.name ?? payment.id,
        // The intent inherits this, which is how a `charge.refunded` or a failed
        // intent finds its way back to the ledger row.
        'payment_intent_data[metadata][payment_id]': payment.id,
        'metadata[payment_id]': payment.id,
      });

      const session = await post<StripeCheckoutSession>(
        '/v1/checkout/sessions',
        body,
        `checkout:${payment.id}`,
      );
      return checkoutSessionToSession(session);
    },

    async createPortal(request: PortalRequest): Promise<PortalSession> {
      const body = form({
        customer: request.customerRef,
        return_url: request.returnUrl,
      });
      // No idempotency key: a portal session is a short-lived URL, and a caller
      // that retries wants a live one rather than yesterday's.
      const session = await post<StripePortalSession>('/v1/billing_portal/sessions', body, undefined);
      return portalSessionToSession(session);
    },

    async verifyWebhook(request: Request): Promise<PaymentEvent[]> {
      if (!webhookSecret) {
        throw new StripeShapeError('stripe: verifyWebhook needs a webhookSecret');
      }
      const header = request.headers.get('Stripe-Signature');
      if (!header) throw new StripeShapeError('stripe: no Stripe-Signature header');

      const { timestamp, signatures } = parseSignatureHeader(header);
      if (Math.abs(now() - timestamp * 1000) > tolerance) {
        throw new StripeShapeError('stripe: the webhook signature is outside the tolerance window');
      }

      // The raw body, exactly as sent: a re-serialized object changes the bytes
      // the signature covers.
      const payload = await request.text();
      const expected = await hmacSha256(webhookSecret, `${timestamp}.${payload}`);
      if (!signatures.some((signature) => timingSafeEqual(signature, expected))) {
        throw new StripeShapeError('stripe: the webhook signature does not match');
      }

      let event: StripeEvent;
      try {
        event = JSON.parse(payload) as StripeEvent;
      } catch {
        throw new StripeShapeError('stripe: the webhook body is not JSON');
      }
      return stripeEventToPaymentEvents(event);
    },
  };
}
