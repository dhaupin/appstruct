/**
 * The store port.
 *
 * This is a public contract: more than one product will implement it, and the
 * tenth implementation should inherit the invariants instead of rediscovering
 * them. `storeConformance` is those invariants, as code.
 *
 * What the port promises, and every implementation must honour:
 *
 *  1. `insert` refuses a payment whose `idempotencyKey` is already stored. The
 *     uniqueness is enforced by the store, not by a caller's read-then-write,
 *     because that is the race the key exists to lose. A taken *id* is a
 *     different refusal and gets a different error: the two are not the same
 *     mistake and a caller retrying on the wrong one retries forever.
 *  2. `update` only applies if the stored version equals `expectedVersion`, and
 *     the store assigns `expectedVersion + 1`. Two writers cannot both win.
 *  3. The ledger is append-only and ordered. `append` never rewrites, and `seq`
 *     strictly increases per payment.
 *  4. `refunded` never exceeds `amount`, on insert and on update. The service
 *     refuses an over-refund before it reaches a store; the store refuses it
 *     because the service is not the only writer and this is the money.
 *
 * There is deliberately no transaction in this port. A store backed by a
 * database can offer one through its own interface, but requiring it here would
 * exclude the stores that are not.
 */

import type { Money } from './money.js';
import type { PaymentStatus } from './state.js';

/** Bumped when the port's meaning changes, not when it grows. */
export const STORE_PORT_VERSION = 2;

export interface Payment {
  readonly id: string;
  readonly status: PaymentStatus;
  readonly amount: Money;
  /** Total refunded so far, never greater than `amount`. */
  readonly refunded: Money;
  readonly version: number;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly idempotencyKey: string;
  readonly providerRef?: string;
  readonly metadata?: Readonly<Record<string, string>>;
}

export interface LedgerEntry {
  /** Position within the payment's ledger, starting at 1. */
  readonly seq: number;
  readonly paymentId: string;
  readonly at: number;
  readonly type: string;
  readonly data: unknown;
}

export interface PaymentStore {
  /** Rejects with `DuplicateIdempotencyKeyError` when the key is taken. */
  insert(payment: Payment): Promise<void>;
  get(id: string): Promise<Payment | null>;
  findByIdempotencyKey(key: string): Promise<Payment | null>;
  /** Optimistic: rejects with `VersionConflictError` unless the stored version matches. */
  update(payment: Omit<Payment, 'version'>, expectedVersion: number): Promise<Payment>;
  /** Append-only. The store assigns `seq`. */
  append(entry: Omit<LedgerEntry, 'seq'>): Promise<LedgerEntry>;
  ledger(paymentId: string): Promise<LedgerEntry[]>;
}

export class PaymentNotFoundError extends Error {
  readonly code = 'PAYMENT_NOT_FOUND';
  constructor(readonly paymentId: string) {
    super(`payment: ${paymentId} does not exist`);
    this.name = 'PaymentNotFoundError';
  }
}

export class DuplicateIdempotencyKeyError extends Error {
  readonly code = 'DUPLICATE_IDEMPOTENCY_KEY';
  constructor(readonly idempotencyKey: string) {
    super(`payment: idempotency key ${idempotencyKey} is already used`);
    this.name = 'DuplicateIdempotencyKeyError';
  }
}

export class DuplicatePaymentIdError extends Error {
  readonly code = 'DUPLICATE_PAYMENT_ID';
  constructor(readonly paymentId: string) {
    super(`payment: id ${paymentId} is already stored`);
    this.name = 'DuplicatePaymentIdError';
  }
}

export class RefundExceedsAmountError extends Error {
  readonly code = 'REFUND_EXCEEDS_AMOUNT';
  constructor(readonly paymentId: string, readonly refunded: number, readonly amount: number) {
    super(`payment: ${paymentId} refunded ${refunded} of ${amount}, which is more than was charged`);
    this.name = 'RefundExceedsAmountError';
  }
}

export class VersionConflictError extends Error {
  readonly code = 'VERSION_CONFLICT';
  constructor(readonly paymentId: string, readonly expected: number, readonly actual: number) {
    super(`payment: ${paymentId} is at version ${actual}, not ${expected}`);
    this.name = 'VersionConflictError';
  }
}
