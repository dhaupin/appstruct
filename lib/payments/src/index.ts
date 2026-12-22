/**
 * @creadev.org/payments
 *
 * The model: money in integer minor units, a payment state machine, the store
 * port with its conformance suite, the provider port, and an optional gateway
 * port for hosted checkout and webhook settlement.
 *
 * It does not import `@creadev.org/db` or a driver. Persistence is a port, and
 * the arrow from a store implementation to a database runs outside this package.
 */

export { money, add, subtract, sum, isZero, equals, MoneyError } from './money.js';
export type { Money } from './money.js';

export {
  allowedFrom,
  assertTransition,
  canTransition,
  isTerminal,
  InvalidTransitionError,
  TERMINAL,
} from './state.js';
export type { PaymentStatus } from './state.js';

export {
  STORE_PORT_VERSION,
  DuplicateIdempotencyKeyError,
  DuplicatePaymentIdError,
  PaymentNotFoundError,
  RefundExceedsAmountError,
  VersionConflictError,
} from './store.js';
export type { LedgerEntry, Payment, PaymentStore } from './store.js';

export { memoryStore } from './memory-store.js';
export {
  GRANT_PORT_VERSION,
  DuplicateGrantIdError,
  GrantError,
  GrantNotFoundError,
  GrantVersionConflictError,
  InvalidGrantTransitionError,
  createGrants,
  effectiveStatus,
  isEntitled,
} from './grant.js';
export type {
  Grant,
  GrantEvent,
  GrantInput,
  GrantKind,
  GrantStatus,
  GrantStore,
  Grants,
  GrantsOptions,
} from './grant.js';
export { memoryGrantStore } from './grant-memory.js';
export { grantConformance } from './grant-conformance.js';
export { storeConformance } from './conformance.js';
export type { ConformanceCase } from './conformance.js';

export { createPayments, PaymentError } from './payments.js';
export type {
  ChargeRequest,
  ChargeResult,
  CheckoutInput,
  CheckoutResult,
  CreateInput,
  Payments,
  PaymentsOptions,
  Provider,
  RefundMode,
} from './payments.js';

export type {
  CheckoutRequest,
  CheckoutSession,
  GatewayCapability,
  PaymentEvent,
  PaymentEventType,
  PaymentGateway,
  PortalRequest,
  PortalSession,
} from './gateway.js';
