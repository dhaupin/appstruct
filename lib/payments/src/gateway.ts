/**
 * The gateway layer: a hosted checkout, a portal, and the events they send back.
 *
 * `Provider` is a charge door: call it, get `succeeded` or `failed`. A hosted
 * gateway cannot be that. It hands back a URL, the payer leaves the page, and
 * the outcome arrives later as a webhook. `charge()` has no way to say "ask me
 * again on Thursday", so folding the two into one port would leave every caller
 * inventing its own poll.
 *
 * The gateway is therefore optional and adds exactly one thing to the ledger: a
 * settlement path. `verifyWebhook` turns a provider request into
 * `PaymentEvent`s, and `Payments.applyEvent` maps one onto the existing state
 * machine. Plans, subscriptions and entitlements stay product policy: this
 * package records money and provider references, not what a plan means.
 */

import type { Money } from './money.js';
import type { Payment } from './store.js';

export type GatewayCapability = 'charge' | 'checkout' | 'portal' | 'webhook';

export interface CheckoutRequest {
  /** The ledger row this session is paying for. */
  payment: Payment;
  successUrl?: string;
  cancelUrl?: string;
  metadata?: Readonly<Record<string, string>>;
}

export interface CheckoutSession {
  /** The provider's id for the session, recorded on the payment row. */
  providerRef: string;
  url: string;
  expiresAt?: number;
}

export interface PortalRequest {
  /** The provider's customer id, which the host keeps as product policy. */
  customerRef: string;
  returnUrl?: string;
}

export interface PortalSession {
  url: string;
}

export type PaymentEventType =
  | 'payment.processing'
  | 'payment.succeeded'
  | 'payment.failed'
  | 'payment.canceled'
  | 'payment.refunded';

/**
 * A provider event, in this package's vocabulary.
 *
 * `paymentId` is required: the id has to round-trip through the provider
 * (`client_reference_id` in Stripe, metadata elsewhere) because the store port
 * has no lookup by provider reference. A gateway that cannot carry it back
 * cannot settle.
 */
export interface PaymentEvent {
  type: PaymentEventType;
  paymentId: string;
  providerRef: string;
  /** Present on a refund; absent means the whole payment. */
  amount?: Money;
  reason?: string;
  /** The provider's own event id, for the host's replay window. */
  id?: string;
  at?: number;
  raw?: unknown;
}

export interface PaymentGateway {
  id: string;
  capabilities: readonly GatewayCapability[];
  createCheckout?(request: CheckoutRequest): Promise<CheckoutSession>;
  createPortal?(request: PortalRequest): Promise<PortalSession>;
  /**
   * Verify the signature and normalize, or throw. An unverified body is never
   * an event: returning one turns a public endpoint into a settlement API.
   */
  verifyWebhook?(request: Request): Promise<PaymentEvent[]>;
}
