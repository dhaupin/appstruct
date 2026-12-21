/**
 * @creadev.org/payments
 *
 * The model: money in integer minor units, a payment state machine, the store
 * port with its conformance suite, and the provider port.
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
  PaymentNotFoundError,
  VersionConflictError,
} from './store.js';
export type { LedgerEntry, Payment, PaymentStore } from './store.js';

export { memoryStore } from './memory-store.js';
export { storeConformance } from './conformance.js';
export type { ConformanceCase } from './conformance.js';

export { createPayments, PaymentError } from './payments.js';
export type { ChargeRequest, ChargeResult, CreateInput, Payments, PaymentsOptions, Provider } from './payments.js';
