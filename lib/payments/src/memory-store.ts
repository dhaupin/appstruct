/**
 * An in-memory store that passes the conformance suite.
 *
 * It exists so the suite has a reference implementation and so a product can
 * start without a database. It is **not durable**: a restart loses every payment
 * and every ledger entry. Do not put it behind anything that takes money.
 */

import { money } from './money.js';
import {
  DuplicateIdempotencyKeyError,
  DuplicatePaymentIdError,
  RefundExceedsAmountError,
  VersionConflictError,
  type LedgerEntry,
  type Payment,
  type PaymentStore,
} from './store.js';

const clone = <T>(value: T): T => structuredClone(value);

export function memoryStore(): PaymentStore {
  const payments = new Map<string, Payment>();
  const byKey = new Map<string, string>();
  const ledgers = new Map<string, LedgerEntry[]>();
  let nextSeq = new Map<string, number>();

  return {
    async insert(payment: Payment): Promise<void> {
      if (byKey.has(payment.idempotencyKey)) {
        throw new DuplicateIdempotencyKeyError(payment.idempotencyKey);
      }
      if (payments.has(payment.id)) throw new DuplicatePaymentIdError(payment.id);

      const refunded = payment.refunded ?? money(0, payment.amount.currency);
      if (refunded.amount > payment.amount.amount) {
        throw new RefundExceedsAmountError(payment.id, refunded.amount, payment.amount.amount);
      }

      const stored: Payment = clone({
        ...payment,
        // The port owns this one: a caller cannot insert at a version it chose.
        version: 1,
        refunded,
      });
      payments.set(stored.id, stored);
      byKey.set(stored.idempotencyKey, stored.id);
    },

    async get(id: string): Promise<Payment | null> {
      const found = payments.get(id);
      return found ? clone(found) : null;
    },

    async findByIdempotencyKey(key: string): Promise<Payment | null> {
      const id = byKey.get(key);
      if (!id) return null;
      const found = payments.get(id);
      return found ? clone(found) : null;
    },

    async update(payment: Omit<Payment, 'version'>, expectedVersion: number): Promise<Payment> {
      const current = payments.get(payment.id);
      if (!current) throw new Error(`payment: ${payment.id} is not stored`);
      if (current.version !== expectedVersion) {
        throw new VersionConflictError(payment.id, expectedVersion, current.version);
      }
      if (current.idempotencyKey !== payment.idempotencyKey) {
        throw new Error('payment: an update cannot change the idempotency key');
      }
      if (payment.refunded.amount > payment.amount.amount) {
        throw new RefundExceedsAmountError(payment.id, payment.refunded.amount, payment.amount.amount);
      }

      const next: Payment = clone({ ...payment, version: expectedVersion + 1 });
      payments.set(next.id, next);
      return clone(next);
    },

    async append(entry: Omit<LedgerEntry, 'seq'>): Promise<LedgerEntry> {
      const ledger = ledgers.get(entry.paymentId) ?? [];
      const seq = (nextSeq.get(entry.paymentId) ?? 0) + 1;
      nextSeq.set(entry.paymentId, seq);

      const stored: LedgerEntry = clone({ ...entry, seq });
      // Copy-on-append: an earlier entry object is never mutated.
      ledgers.set(entry.paymentId, [...ledger, stored]);
      return clone(stored);
    },

    async ledger(paymentId: string): Promise<LedgerEntry[]> {
      return clone(ledgers.get(paymentId) ?? []);
    },
  };
}
