/**
 * `@creadev.org/payments/stripe`
 *
 * The Stripe adapter (pure mapping) and connector (the only dialer, with its
 * transport injected). The core package imports neither.
 */

export {
  StripeShapeError,
  checkoutSessionToSession,
  portalSessionToSession,
  stripeEventToPaymentEvents,
} from './adapter.js';
export type { StripeCheckoutSession, StripeEvent, StripePortalSession } from './adapter.js';
export { StripeError, createStripeConnector } from './connector.js';
export type { FetchLike, StripeConnectorOptions } from './connector.js';
